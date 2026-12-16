/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript script */
/**
 * Publishes this private repo's history into a local clone of the public repo, commit by commit.
 * Only files the allow-list (`public-files.txt`) names go public. Every published commit's added
 * lines and message are checked for personal details first; a hit stops the run before that
 * commit is made. See README.md beside this file.
 *
 *   node scripts/publish/publish.mjs --public <clone> [--from <commit>] [--dry-run]
 *     [--branch new-look] [--private <repo>] [--state <file>]
 */
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const FIRST_TITLE = 'Learning Curve v0.1.0 source'
const CONFIG_DIR = 'scripts/publish'

// ---------- allow-list ----------

function globToRegex(glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++
        if (glob[i + 1] === '/') {
          i++
          re += '(?:.*/)?'
        } else re += '.*'
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else if (c === '[') {
      const end = glob.indexOf(']', i + 1)
      if (end === -1) re += '\\['
      else {
        re += glob.slice(i, end + 1).replace(/^\[!/, '[^')
        i = end
      }
    } else re += c.replace(/[.+^${}()|\\]/g, '\\$&')
  }
  return re
}

/**
 * Parses gitignore-style patterns: `#` comments, `!` to exclude again, a leading `/` or any inner
 * `/` anchors to the repo root, a bare name matches at any depth, a trailing `/` means a folder.
 * A pattern that matches a folder takes in everything under it. The last matching pattern wins.
 */
export function parseAllowList(text) {
  const rules = []
  for (const raw of text.split('\n')) {
    let line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const negate = line.startsWith('!')
    if (negate) line = line.slice(1)
    if (line.endsWith('/')) line = line.slice(0, -1)
    const anchored = line.startsWith('/') || line.includes('/')
    if (line.startsWith('/')) line = line.slice(1)
    const body = globToRegex(line)
    rules.push({ negate, re: new RegExp(anchored ? `^${body}$` : `^(?:.*/)?${body}$`) })
  }
  return rules
}

/** Whether `path` (repo-relative, forward slashes) may go public under `rules`. */
export function isAllowed(rules, path) {
  const parts = path.split('/')
  const candidates = parts.map((_, i) => parts.slice(0, i + 1).join('/'))
  let allowed = false
  for (const rule of rules) if (candidates.some((c) => rule.re.test(c))) allowed = !rule.negate
  return allowed
}

// ---------- personal-data checks ----------

const PLACEHOLDER_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net)|invalid|test|example|localhost)$/i
const FILE_SUFFIX = /\.(?:png|jpe?g|gif|svg|webp|icns|pdf|json|[cm]?[jt]sx?)$/i
const PLACEHOLDER_HOMES = ['shared', 'user', 'name', 'example', 'someone', 'learner', 'student']

export const BUILT_IN_RULES = [
  {
    name: 'absolute home path',
    re: /\/Users\/([A-Za-z0-9._-]+)\//g,
    // Tests use made-up homes (/Users/x/, /Users/sam/); the deny-list catches a real name.
    keep: (m) => m[1].length > 3 && !PLACEHOLDER_HOMES.includes(m[1].toLowerCase()),
    value: (m) => m[1]
  },
  {
    name: 'email address',
    // package-lock.json quotes third-party maintainers' notes, not ours.
    skipFile: /(?:^|\/)package-lock\.json$/,
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    keep: (m, line) => {
      const [local, domain] = m[0].split('@')
      // user:password@host and scheme://user@host in URLs, and icon@2x.png names.
      const before = line.slice(0, m.index)
      if (before.endsWith(':') || /\/\/[^\s/]*$/.test(before) || FILE_SUFFIX.test(domain))
        return false
      if (/^(?:no-?reply)/i.test(local)) return false
      if (PLACEHOLDER_DOMAIN.test(domain)) return false
      // A GitHub noreply address shows only a username, by design (the public commits' author).
      if (/^users\.noreply\.github\.com$/i.test(domain)) return false
      // npm's git URLs (git+ssh://git@github.com/...) are not addresses.
      return !(local === 'git' && /^(?:github|gitlab|bitbucket)\.(?:com|org)$/.test(domain))
    }
  },
  { name: 'API key (sk-)', re: /\bsk-[A-Za-z0-9_-]{20,}/g },
  { name: 'GitHub token', re: /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}/g },
  { name: 'Telegram bot token', re: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g }
]

/** Hides a matched value: its first character, then stars. */
export function mask(value) {
  if (value.length <= 2) return '*'.repeat(value.length)
  return value[0] + '*'.repeat(Math.min(value.length - 1, 15))
}

/** Reads the private deny-list: one word, name or address per line, `#` comments. */
export function parseDenyList(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
}

/**
 * The hits in one piece of text, each { line, rule, masked }. `lineNumbers` gives each line's
 * number (default 1, 2, ...); `file` is the path the text comes from, if any.
 */
export function scanText(text, denyList, lineNumbers = null, file = null) {
  const hits = []
  const lines = text.split('\n')
  const lowered = denyList.map((d) => d.toLowerCase())
  lines.forEach((line, i) => {
    const lineNo = lineNumbers ? lineNumbers[i] : i + 1
    const low = line.toLowerCase()
    lowered.forEach((entry, j) => {
      const at = low.indexOf(entry)
      if (at !== -1)
        hits.push({
          line: lineNo,
          rule: 'private deny-list',
          masked: mask(line.slice(at, at + denyList[j].length))
        })
    })
    for (const rule of BUILT_IN_RULES) {
      for (const m of line.matchAll(rule.re)) {
        if (rule.keep && !rule.keep(m, line)) continue
        if (rule.skipFile && rule.skipFile.test(file ?? '')) continue
        hits.push({
          line: lineNo,
          rule: rule.name,
          masked: mask(rule.value ? rule.value(m) : m[0])
        })
      }
    }
  })
  return hits
}

/** Lines of `next` that `prev` does not hold (counted as a multiset), with 1-based numbers. */
/**
 * A private commit's message as it goes public: co-author lines are left off, so the public
 * contributors are only the author in `public-identity.json`.
 */
export function publicMessage(message) {
  return message
    .split('\n')
    .filter((l) => !/^\s*co-authored-by:/i.test(l))
    .join('\n')
    .replace(/\s+$/, '')
}

export function addedLines(prev, next) {
  const counts = new Map()
  for (const l of prev === null ? [] : prev.split('\n')) counts.set(l, (counts.get(l) ?? 0) + 1)
  const out = { lines: [], numbers: [] }
  next.split('\n').forEach((l, i) => {
    const n = counts.get(l) ?? 0
    if (n > 0) counts.set(l, n - 1)
    else {
      out.lines.push(l)
      out.numbers.push(i + 1)
    }
  })
  return out
}

const isBinary = (buf) => buf.subarray(0, 8000).includes(0)

// ---------- git ----------

function git(cwd, args, opts = {}) {
  return execFileSync('git', args, {
    cwd,
    encoding: opts.buffer ? 'buffer' : 'utf8',
    input: opts.input,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    maxBuffer: 512 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe']
  })
}

function tryGit(cwd, args) {
  try {
    return git(cwd, args).trim()
  } catch {
    return null
  }
}

/** path -> { mode, sha } for every file in `rev`, kept to the allow-list. */
function treeAt(cwd, rev, rules) {
  const map = new Map()
  const out = git(cwd, ['ls-tree', '-r', '-z', '--full-tree', rev])
  for (const entry of out.split('\0')) {
    if (!entry) continue
    const tab = entry.indexOf('\t')
    const [mode, type, sha] = entry.slice(0, tab).split(' ')
    const path = entry.slice(tab + 1)
    if (type === 'blob' && isAllowed(rules, path)) map.set(path, { mode, sha })
  }
  return map
}

function blob(repos, sha) {
  for (const cwd of repos) {
    try {
      return git(cwd, ['cat-file', 'blob', sha], { buffer: true })
    } catch {
      // not in this repo; try the next
    }
  }
  throw new Error(`blob ${sha} not found`)
}

/** What turning the public state `from` into `to` changes: [{ path, kind: A|M|D, entry }]. */
export function diffTrees(from, to) {
  const changes = []
  for (const [path, entry] of to) {
    const old = from.get(path)
    if (!old) changes.push({ path, kind: 'A', entry })
    else if (old.sha !== entry.sha || old.mode !== entry.mode)
      changes.push({ path, kind: 'M', entry })
  }
  for (const path of from.keys()) if (!to.has(path)) changes.push({ path, kind: 'D' })
  return changes.sort((a, b) => a.path.localeCompare(b.path))
}

// ---------- publishing ----------

function readConfig(privateDir, statePath) {
  const dir = join(privateDir, CONFIG_DIR)
  const rules = parseAllowList(readFileSync(join(dir, 'public-files.txt'), 'utf8'))
  const identity = JSON.parse(readFileSync(join(dir, 'public-identity.json'), 'utf8'))
  const denyPath = join(dir, 'private-denylist.txt')
  const denyList = existsSync(denyPath) ? parseDenyList(readFileSync(denyPath, 'utf8')) : null
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : null
  return { rules, identity, denyList, state }
}

function checkChanges(changes, from, repos, denyList, message) {
  const hits = []
  for (const c of changes) {
    if (c.kind === 'D') continue
    for (const h of scanText(c.path, denyList)) hits.push({ ...h, where: `${c.path} (file name)` })
    const next = blob(repos, c.entry.sha)
    if (isBinary(next)) continue
    const prevEntry = from.get(c.path)
    const prev = prevEntry ? blob(repos, prevEntry.sha) : null
    const added = addedLines(
      prev && !isBinary(prev) ? prev.toString('utf8') : null,
      next.toString('utf8')
    )
    for (const h of scanText(added.lines.join('\n'), denyList, added.numbers, c.path))
      hits.push({ ...h, where: `${c.path}:${h.line}` })
  }
  for (const h of scanText(message, denyList, null))
    hits.push({ ...h, where: `commit message:${h.line}` })
  return hits
}

function removeEmptyDirs(root, path) {
  let dir = dirname(join(root, path))
  while (dir.startsWith(root) && dir !== root) {
    if (!existsSync(dir) || readdirSync(dir).length > 0) return
    rmdirSync(dir)
    dir = dirname(dir)
  }
}

function writeChanges(publicDir, changes, repos) {
  for (const c of changes) {
    const target = join(publicDir, c.path)
    if (c.kind === 'D') {
      rmSync(target, { force: true })
      removeEmptyDirs(publicDir, c.path)
      continue
    }
    mkdirSync(dirname(target), { recursive: true })
    rmSync(target, { force: true })
    const content = blob(repos, c.entry.sha)
    if (c.entry.mode === '120000') symlinkSync(content.toString('utf8'), target)
    else {
      writeFileSync(target, content)
      chmodSync(target, c.entry.mode === '100755' ? 0o755 : 0o644)
    }
  }
  git(publicDir, ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], {
    input: changes.map((c) => c.path).join('\0')
  })
}

function commitPublic(publicDir, identity, message, date) {
  if (tryGit(publicDir, ['diff', '--cached', '--quiet']) !== null) return false
  const who = {
    GIT_AUTHOR_NAME: identity.name,
    GIT_AUTHOR_EMAIL: identity.email,
    GIT_COMMITTER_NAME: identity.name,
    GIT_COMMITTER_EMAIL: identity.email,
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date
  }
  git(publicDir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-F', '-'], {
    input: message.endsWith('\n') ? message : `${message}\n`,
    env: who
  })
  return true
}

const short = (sha) => sha.slice(0, 7)

/** Git's raw date format in UTC ("<seconds> +0000"), so no commit shows the owner's time zone. */
export const utcDate = (ms) => `${Math.floor(ms / 1000)} +0000`

function printHits(log, hits) {
  for (const h of hits) log(`    ${h.where}  ${h.rule}  ${h.masked}`)
}

/**
 * Runs one publish. Returns the exit code (0 fine, 1 personal details found or bad input).
 * `log` receives every line of output.
 */
export function publish({
  privateDir,
  publicDir,
  branch = 'new-look',
  from = null,
  dryRun = false,
  statePath = null,
  log = console.log
}) {
  privateDir = realpathSync(resolve(privateDir))
  publicDir = realpathSync(resolve(publicDir))
  if (privateDir === publicDir) {
    log('The public clone must be a different folder from this repo.')
    return 1
  }
  statePath = statePath ?? join(privateDir, CONFIG_DIR, 'private-state.json')
  const { rules, identity, denyList, state } = readConfig(privateDir, statePath)
  if (!denyList) log(`warning: no ${CONFIG_DIR}/private-denylist.txt; only built-in checks run.`)
  const deny = denyList ?? []
  const repos = [privateDir, publicDir]
  const tip = git(privateDir, ['rev-parse', '--verify', `${branch}^{commit}`]).trim()

  if (!dryRun && git(publicDir, ['status', '--porcelain']).trim()) {
    log('The public clone has uncommitted changes; commit or remove them first.')
    return 1
  }
  const publicHead = tryGit(publicDir, ['rev-parse', '--verify', '-q', 'HEAD^{commit}'])
  let current = publicHead ? treeAt(publicDir, publicHead, rules) : new Map()
  const saveState = (sha) => {
    if (dryRun) return
    writeFileSync(statePath, `${JSON.stringify({ branch, lastPublished: sha }, null, 2)}\n`)
  }

  const last = from
    ? git(privateDir, ['rev-parse', '--verify', `${from}^{commit}`]).trim()
    : state?.lastPublished

  // First run: one snapshot commit of the allow-listed tree at the branch tip.
  if (!last) {
    const to = treeAt(privateDir, tip, rules)
    const changes = diffTrees(current, to)
    log(
      `${dryRun ? 'would publish' : 'publish'} first snapshot of ${short(tip)}: "${FIRST_TITLE}" (${changes.length} files)`
    )
    for (const c of changes) log(`    ${c.kind} ${c.path}`)
    const hits = checkChanges(changes, current, repos, deny, FIRST_TITLE)
    if (hits.length) {
      log(`personal details found in the snapshot (${hits.length}); nothing was committed:`)
      printHits(log, hits)
      return 1
    }
    if (dryRun) return 0
    writeChanges(publicDir, changes, repos)
    commitPublic(publicDir, identity, FIRST_TITLE, utcDate(Date.now()))
    saveState(tip)
    log(`done: marked ${short(tip)} as published.`)
    return 0
  }

  const list = git(privateDir, ['rev-list', '--first-parent', '--reverse', `${last}..${tip}`])
    .split('\n')
    .filter(Boolean)
  if (!list.length) {
    log('Nothing new to publish.')
    return 0
  }
  let failed = false
  for (const sha of list) {
    const message = publicMessage(git(privateDir, ['log', '-1', '--format=%B', sha]))
    const date = utcDate(Number(git(privateDir, ['log', '-1', '--format=%at', sha]).trim()) * 1000)
    const title = message.split('\n')[0]
    const to = treeAt(privateDir, sha, rules)
    const changes = diffTrees(current, to)
    if (!changes.length) {
      log(`skip    ${short(sha)} ${title} (no public files)`)
      saveState(sha)
      continue
    }
    log(`${dryRun ? 'would publish' : 'publish'} ${short(sha)} ${title}`)
    for (const c of changes) log(`    ${c.kind} ${c.path}`)
    const hits = checkChanges(changes, current, repos, deny, message)
    if (hits.length) {
      log(`  personal details found in ${short(sha)} (${hits.length}):`)
      printHits(log, hits)
      failed = true
      if (!dryRun) {
        log(
          `Stopped before committing ${short(sha)}. Fix the private commit or the lists, then run again.`
        )
        return 1
      }
    } else if (!dryRun) {
      writeChanges(publicDir, changes, repos)
      commitPublic(publicDir, identity, message, date)
      saveState(sha)
    }
    current = to
  }
  return failed ? 1 : 0
}

export function parseArgs(argv) {
  const opts = { dryRun: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run') opts.dryRun = true
    else if (['--public', '--from', '--branch', '--private', '--state'].includes(a)) {
      const v = argv[++i]
      if (!v) throw new Error(`${a} needs a value`)
      const key = {
        '--public': 'publicDir',
        '--from': 'from',
        '--branch': 'branch',
        '--private': 'privateDir',
        '--state': 'statePath'
      }[a]
      opts[key] = v
    } else throw new Error(`unknown option ${a}`)
  }
  if (!opts.publicDir) throw new Error('--public <path-to-public-clone> is required')
  return opts
}

const isMain =
  process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
if (isMain) {
  let opts
  try {
    opts = parseArgs(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exit(2)
  }
  const privateDir = opts.privateDir ?? git(process.cwd(), ['rev-parse', '--show-toplevel']).trim()
  process.exit(publish({ ...opts, privateDir }))
}
