import { describe, expect, it } from 'vitest'
import { CATALOG } from '../../src/core/subjects/catalog'

describe('subject catalogue', () => {
  it('splits computer science into the syllabus subtopics', () => {
    const cs = CATALOG.find((s) => s.id === 'cs-sl')!
    expect(cs.topics.length).toBeGreaterThanOrEqual(18)
    for (const code of ['A1.1', 'A1.4', 'A2.4', 'A3.3', 'A4.3', 'B2.4', 'B3.1'])
      expect(cs.topics.map((t) => t.code)).toContain(code)
  })

  it("math has the tracker's 40 ids, every topic id is unique, every topic's area exists", () => {
    expect(CATALOG.map((s) => s.id)).toEqual([
      'math-aa-hl',
      'business-hl',
      'english-a-hl',
      'cs-sl',
      'spanish-b-sl',
      'physics-sl'
    ])
    const math = CATALOG.find((s) => s.id === 'math-aa-hl')!
    expect(math.topics).toHaveLength(40)
    const ids = math.topics.map((t) => t.id)
    for (const id of ['n_seq', 'g_plane', 'c_mac', 'sk_time']) expect(ids).toContain(id)
    expect(math.draft).toBe(false)
    const all = CATALOG.flatMap((s) => s.topics.map((t) => t.id))
    expect(new Set(all).size).toBe(all.length)
    for (const s of CATALOG) {
      const areas = new Set(s.areas.map((a) => a.id))
      for (const t of s.topics) expect(areas.has(t.area)).toBe(true)
      if (s.id !== 'math-aa-hl') expect(s.draft).toBe(true)
      expect(s.topics.length).toBeGreaterThan(0)
    }
  })
})
