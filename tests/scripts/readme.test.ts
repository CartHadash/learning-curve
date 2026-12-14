import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { OTHER_KEYS, SHORTCUTS } from '../../src/renderer/src/keyboard/shortcuts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const guide = readFileSync(join(root, 'docs', 'getting-started.md'), 'utf8')

/** The paths a page links to or shows, without web links, `../../` GitHub links and anchors. */
function localTargets(text: string): string[] {
  const md = [...text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].map((m) => m[1])
  const html = [...text.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1])
  return [...md, ...html].filter((p) => !/^(https?:|mailto:|\.\.\/\.\.\/)/.test(p))
}

describe('README', () => {
  it('has the front-page parts in order', () => {
    const order = [
      'My inspiration',
      'How a lesson works',
      'Personas',
      'Install',
      'Ideas',
      'Build it yourself',
      'Thanks',
      'License'
    ].map((h) => readme.indexOf(`\n## ${h}\n`))
    expect(order.every((i) => i > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('points to the getting-started guide', () => {
    expect(readme).toContain('docs/getting-started.md')
  })

  it('every file it links to or shows exists', () => {
    for (const p of localTargets(readme)) expect(existsSync(join(root, p)), p).toBe(true)
  })

  it('has no em dash', () => {
    expect(readme).not.toContain('—')
  })
})

describe('Getting started guide', () => {
  it('has its parts in order', () => {
    const order = [
      'What you need',
      'Install',
      'Connect an AI',
      'Your first lesson',
      'Keyboard shortcuts',
      'Where your data lives',
      'Removing Learning Curve'
    ].map((h) => guide.indexOf(`\n## ${h}\n`))
    expect(order.every((i) => i > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('lists every keyboard shortcut', () => {
    // A table row whose first cell is the key (Prettier pads the cells).
    const firstCells = guide
      .split('\n')
      .filter((l) => l.startsWith('|'))
      .map((l) => l.split('|')[1].trim())
    for (const k of [...SHORTCUTS, ...OTHER_KEYS]) expect(firstCells).toContain(k.display)
  })

  it('says where the data lives', () => {
    expect(guide).toContain('~/Library/Application Support/Learning Curve')
  })

  it('every file it links to or shows exists', () => {
    for (const p of localTargets(guide)) expect(existsSync(join(root, 'docs', p)), p).toBe(true)
  })

  it('has no em dash', () => {
    expect(guide).not.toContain('—')
  })

  it('is honest about Claude Code and Codex reporting (final review)', () => {
    expect(guide).not.toContain('nothing else leaves your Mac')
    expect(guide).toContain('may send their own usage and error reports')
  })

  it('removing the app removes the whole data folder (final review)', () => {
    const removing = guide.slice(guide.indexOf('## Removing'))
    expect(removing).toMatch(
      /2\. Quit Learning Curve, then move the whole `~\/Library\/Application Support\/Learning Curve` folder to the Bin/
    )
    expect(removing).toContain('~/.claude/projects')
  })
})
