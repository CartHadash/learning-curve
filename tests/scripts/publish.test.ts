import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  FIRST_TITLE,
  isAllowed,
  mask,
  parseAllowList,
  publicMessage,
  publish,
  scanText
  // @ts-expect-error: a plain .mjs script, without type declarations
} from '../../scripts/publish/publish.mjs'

const ALLOW = `/src/\n/README.md\n/scripts/\n!/scripts/publish/private-*\n`
const temps: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

function commit(
  repo: string,
  message: string,
  files: Record<string, string>,
  remove: string[] = []
): void {
  write(repo, files)
  for (const path of remove) rmSync(join(repo, path))
  git(repo, 'add', '-A')
  git(
    repo,
    '-c',
    'user.name=Pat Example',
    '-c',
    'user.email=pat@example.com',
    'commit',
    '-q',
    '-m',
    message
  )
}

/** A made-up private repo on `new-look` with publish config, and an empty public clone. */
function setup(deny = 'Zebedee\n'): {
  priv: string
  pub: string
  run: (o?: object) => { code: number; out: string }
} {
  const priv = tempDir('lc-priv-')
  const pub = tempDir('lc-pub-')
  git(priv, 'init', '-q', '-b', 'new-look')
  git(pub, 'init', '-q', '-b', 'main')
  write(priv, {
    'scripts/publish/public-files.txt': ALLOW,
    'scripts/publish/public-identity.json': '{"name":"Public Bot","email":"noreply@bot.invalid"}',
    'scripts/publish/private-denylist.txt': deny
  })
  commit(priv, 'Start', { 'src/a.ts': 'export const a = 1\n', 'notes/plan.md': 'private\n' })
  const run = (o: object = {}): { code: number; out: string } => {
    const lines: string[] = []
    const code = publish({
      privateDir: priv,
      publicDir: pub,
      log: (l: string) => lines.push(l),
      ...o
    })
    return { code, out: lines.join('\n') }
  }
  return { priv, pub, run }
}

const titles = (pub: string): string[] => git(pub, 'log', '--reverse', '--format=%s').split('\n')

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('allow-list', () => {
  const rules = parseAllowList(
    `# c\n/src/\n/README.md\n*.md\n!/docs/plans/\n/scripts/**\n!/scripts/publish/private-*\n/tsconfig*.json\n`
  )
  it.each([
    ['src/main/x.ts', true],
    ['README.md', true],
    ['docs/plans/a.md', false],
    ['docs/other.md', true],
    ['scripts/publish/publish.mjs', true],
    ['scripts/publish/private-state.json', false],
    ['tsconfig.web.json', true],
    ['spike/x.ts', false],
    ['srcx/a.ts', false]
  ])('%s -> %s', (path, expected) => {
    expect(isAllowed(rules, path)).toBe(expected)
  })
})

describe('checks', () => {
  it('lets a GitHub noreply address through, but not a real one', () => {
    const at = '@'
    const hits = scanText(
      `"email": "123+someone${at}users.noreply.github.com"\nreal pat${at}github.com`,
      []
    )
    expect(hits.map((h: { line: number }) => h.line)).toEqual([2])
  })

  it('leaves co-author lines off a public message', () => {
    expect(publicMessage('Fix it\n\nWhy.\n\nCo-Authored-By: Bot <noreply@anthropic.com>\n')).toBe(
      'Fix it\n\nWhy.'
    )
    expect(publicMessage('Fix it\n\nco-authored-by: A <a@b.invalid>')).toBe('Fix it')
  })

  it('finds deny-list words, home paths, emails and tokens, masked', () => {
    // Joined at run time, so this file itself passes the publish checks.
    const at = '@'
    const sample = [
      'by zebedee',
      `/${'Users'}/realname/x`,
      `mail pat${at}school.org`,
      `key ${'sk'}-abcdefghijklmnopqrstuvwxyz`,
      `ok noreply${at}x.com /${'Users'}/x/ a${at}2x.png https://u:p${at}h.io`
    ].join('\n')
    const hits = scanText(sample, ['Zebedee'])
    expect(hits.map((h: { rule: string; line: number }) => `${h.line} ${h.rule}`)).toEqual([
      '1 private deny-list',
      '2 absolute home path',
      '3 email address',
      '4 API key (sk-)'
    ])
    expect(hits[0].masked).toBe('z******')
    expect(JSON.stringify(hits)).not.toMatch(/zebedee|realname|school|abcdef/)
    expect(mask('ab')).toBe('**')
  })
})

describe('publish', () => {
  it('first run publishes one snapshot of the allow-listed tree and marks the tip', () => {
    const { priv, pub, run } = setup()
    commit(priv, 'Second', { 'README.md': '# Hi\n' })
    expect(run().code).toBe(0)
    expect(titles(pub)).toEqual([FIRST_TITLE])
    expect(git(pub, 'ls-files').split('\n')).toEqual([
      'README.md',
      'scripts/publish/public-files.txt',
      'scripts/publish/public-identity.json',
      'src/a.ts'
    ])
    expect(git(pub, 'log', '-1', '--format=%an <%ae>')).toBe('Public Bot <noreply@bot.invalid>')
    const state = JSON.parse(readFileSync(join(priv, 'scripts/publish/private-state.json'), 'utf8'))
    expect(state.lastPublished).toBe(git(priv, 'rev-parse', 'HEAD'))
  })

  it('replays later commits in order with their messages, skips private-only ones, deletes removed files', () => {
    const { priv, pub, run } = setup()
    expect(run().code).toBe(0)
    commit(priv, 'Add b\n\nWhy it matters.\n\nCo-Authored-By: Bot <noreply@anthropic.com>', {
      'src/b.ts': 'b\n'
    })
    commit(priv, 'Edit the plan', { 'notes/plan.md': 'more\n' })
    commit(priv, 'Remove a', {}, ['src/a.ts'])
    const date = git(priv, 'log', '-1', '--format=%at', 'HEAD~2')
    const { code, out } = run()
    expect(code).toBe(0)
    expect(out).toMatch(/skip\s+\w+ Edit the plan/)
    expect(titles(pub)).toEqual([FIRST_TITLE, 'Add b', 'Remove a'])
    expect(git(pub, 'log', '-1', '--format=%B', 'HEAD~1').trim()).toBe('Add b\n\nWhy it matters.')
    expect(git(pub, 'log', '-1', '--format=%at', 'HEAD~1')).toBe(date)
    // Dates are written in UTC, so no commit shows the owner's time zone.
    for (const line of git(pub, 'log', '--date=raw', '--format=%ad %cd').trim().split('\n'))
      expect(line).toMatch(/^\d+ \+0000 \d+ \+0000$/)
    expect(existsSync(join(pub, 'src/a.ts'))).toBe(false)
    expect(git(pub, 'ls-files')).not.toContain('notes/')
    expect(run().out).toBe('Nothing new to publish.')
  })

  it('stops before committing on a deny-list hit and prints only a masked value', () => {
    const { priv, pub, run } = setup()
    expect(run().code).toBe(0)
    commit(priv, 'Fine', { 'src/c.ts': 'c\n' })
    commit(priv, 'Oops', { 'src/d.ts': 'x\n// written by Zebedee\n' })
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('src/d.ts:2  private deny-list  Z******')
    expect(out).not.toContain('Zebedee')
    expect(titles(pub)).toEqual([FIRST_TITLE, 'Fine'])
    expect(git(pub, 'status', '--porcelain')).toBe('')
  })

  it('checks commit messages too', () => {
    const { priv, run } = setup()
    expect(run().code).toBe(0)
    commit(priv, 'Thanks zebedee', { 'src/e.ts': 'e\n' })
    expect(run().out).toContain('commit message:1  private deny-list')
  })

  it('dry run lists what it would do and writes nothing', () => {
    const { priv, pub, run } = setup()
    const first = run({ dryRun: true })
    expect(first.code).toBe(0)
    expect(first.out).toContain('would publish first snapshot')
    expect(git(pub, 'rev-list', '--all')).toBe('')
    expect(existsSync(join(priv, 'scripts/publish/private-state.json'))).toBe(false)
    const base = git(priv, 'rev-parse', 'HEAD')
    commit(priv, 'Add f', { 'src/f.ts': 'f\n' })
    const second = run({ dryRun: true, from: base })
    expect(second.out).toMatch(/would publish \w+ Add f/)
    expect(second.out).toContain('    A src/f.ts')
    expect(git(pub, 'rev-list', '--all')).toBe('')
    expect(existsSync(join(pub, 'src'))).toBe(false)
  })
})
