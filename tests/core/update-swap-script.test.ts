import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readSwapLog, SWAP_SCRIPT } from '../../src/core/update/swap-script'

/** A folder with an "old" app, a staged "new" one, and the script, run as if the app had quit. */
function setUp(): { dir: string; current: string; staged: string; run: () => number } {
  const dir = mkdtempSync(join(tmpdir(), 'lc-swap-'))
  const current = join(dir, 'Learning Curve.app')
  const staged = join(dir, '.Learning Curve 0.2.2.app')
  mkdirSync(current)
  writeFileSync(join(current, 'version'), 'old')
  mkdirSync(staged)
  writeFileSync(join(staged, 'version'), 'new')
  const script = join(dir, 'swap.sh')
  writeFileSync(script, SWAP_SCRIPT)
  const dmg = join(dir, 'update.dmg')
  const log = join(dir, 'log')
  // A pid that has already exited: the script goes straight to the swap.
  const gone = Number(execFileSync('/bin/sh', ['-c', 'echo $$']).toString())
  const run = (): number => {
    try {
      execFileSync('/bin/sh', [script, String(gone), current, staged, dmg, log, '/usr/bin/true'])
      return 0
    } catch (e) {
      return (e as { status: number }).status
    }
  }
  return { dir, current, staged, run }
}

describe('swap script', () => {
  it('puts the new app in the old one’s place and leaves nothing behind', () => {
    const { dir, current, staged, run } = setUp()
    expect(run()).toBe(0)
    expect(readFileSync(join(current, 'version'), 'utf8')).toBe('new')
    expect(existsSync(staged)).toBe(false)
    expect(existsSync(`${current}.before-update`)).toBe(false)
    expect(readSwapLog(readFileSync(join(dir, 'log'), 'utf8'))).toBe('ok')
  })

  it('keeps the old app when the folder cannot be changed', () => {
    const { dir, current, run } = setUp()
    chmodSync(dir, 0o555)
    try {
      expect(run()).toBe(1)
      expect(readFileSync(join(current, 'version'), 'utf8')).toBe('old')
    } finally {
      chmodSync(dir, 0o755)
    }
  })

  it('refuses paths that are not apps', () => {
    const { dir, staged } = setUp()
    const script = join(dir, 'swap.sh')
    const run = (current: string): number => {
      try {
        execFileSync('/bin/sh', [
          script,
          '1',
          current,
          staged,
          'x',
          join(dir, 'log'),
          '/usr/bin/true'
        ])
        return 0
      } catch (e) {
        return (e as { status: number }).status
      }
    }
    expect(run(dir)).toBe(2)
    expect(run('')).toBe(2)
    expect(existsSync(staged)).toBe(true)
  })
})

describe('readSwapLog', () => {
  it('reads only the words the script writes', () => {
    expect(readSwapLog('ok\n')).toBe('ok')
    expect(readSwapLog('swap-failed')).toBe('swap-failed')
    expect(readSwapLog('something else')).toBeNull()
    expect(readSwapLog(null)).toBeNull()
  })
})
