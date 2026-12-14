import { describe, expect, it } from 'vitest'
import { parseTrackerExport } from '../../src/core/marks/tracker-import'
import { trackerExport } from '../fixtures/tracker-export'

const known = new Set(['g_line', 'n_seq', 'c_der', 'n_cx'])

describe('parseTrackerExport', () => {
  it('parses papers with per-topic marks and skips unknown topics and questions', () => {
    const r = parseTrackerExport(trackerExport(), known)
    const p1 = r.papers.find((p) => p.sourceId === 'P1-20')!
    expect(p1).toMatchObject({
      name: 'Paper 1 (20 min)',
      date: '2026-09-01',
      got: 14,
      max: 20,
      tAllowed: 20,
      tUsed: 22,
      calc: 'none',
      timed: true,
      well: 'Clean algebra throughout.'
    })
    expect(p1.topics).toEqual([
      { topicId: 'g_line', got: 2, max: 4 },
      { topicId: 'n_seq', got: 12, max: 16 }
    ])
    expect(r.notes.map((n) => n.topicId).sort()).toEqual(['g_line', 'n_cx'])
    expect(r.notes.find((n) => n.topicId === 'n_cx')!.suggestion).toBe(
      'Lost marks on the Argand question.'
    )
    expect(r.assessments[0]).toMatchObject({
      sourceId: 'mock-1',
      papers: { p1: { got: 40, max: 80 }, p2: { got: 50, max: 80 } },
      reported: '5'
    })
    const skipped = r.skipped.join('\n')
    expect(skipped).toMatch(/zz_bad/)
    expect(skipped).toMatch(/zz_gone/)
    expect(skipped).toMatch(/1 logged question/)
  })

  it('a malformed paper is skipped, not thrown', () => {
    const r = parseTrackerExport(trackerExport(), known)
    expect(r.papers.map((p) => p.sourceId).sort()).toEqual(['P1-20', 'P2-30'])
    expect(r.skipped.join('\n')).toMatch(/BROKEN/)
    expect(() => parseTrackerExport('nonsense', known)).toThrow(/tracker export/i)
  })
})
