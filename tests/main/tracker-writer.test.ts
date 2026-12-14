import { mkdtempSync, readdirSync, readFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TrackerWriter } from '../../src/main/papers/tracker-writer'

const papers = { listPastPapers: () => [], allPastQuestions: () => [] }

describe('TrackerWriter', () => {
  it('writing replaces the file in one step', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-tracker-'))
    const w = new TrackerWriter({ papers, folder: () => dir })
    const r = w.refresh()
    expect(r).toEqual({ ok: true, path: join(dir, 'Past papers tracker.md') })
    expect(readFileSync(join(dir, 'Past papers tracker.md'), 'utf8')).toContain(
      '# Past papers tracker'
    )
    expect(readdirSync(dir)).toEqual(['Past papers tracker.md'])
  })

  it('a missing or read-only folder gives a plain message and writes nothing', () => {
    const missing = new TrackerWriter({ papers, folder: () => '/no/such/folder' }).refresh()
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error).toMatch(/folder/i)
    const none = new TrackerWriter({ papers, folder: () => null }).refresh()
    expect(none.ok).toBe(false)
    const ro = mkdtempSync(join(tmpdir(), 'lc-tracker-ro-'))
    chmodSync(ro, 0o500)
    const r = new TrackerWriter({ papers, folder: () => ro }).refresh()
    chmodSync(ro, 0o700)
    expect(r.ok).toBe(false)
    expect(readdirSync(ro)).toEqual([])
  })

  it('remembers the last failure until a write works, so the screen can say so', () => {
    let folder = '/no/such/folder'
    const w = new TrackerWriter({ papers, folder: () => folder })
    w.refresh()
    expect(w.lastError).toMatch(/missing/i)
    folder = mkdtempSync(join(tmpdir(), 'lc-tracker-'))
    w.refresh()
    expect(w.lastError).toBeNull()
  })
})
