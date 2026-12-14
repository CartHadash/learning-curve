import { describe, expect, it } from 'vitest'
import { mistakeBrief } from '../../src/core/marks/mistake-brief'

describe('mistakeBrief', () => {
  it('lists recurring patterns with counts and topics', () => {
    const names: Record<string, string> = {
      g_plane: 'Planes & intersections',
      g_line: 'Lines in 3D'
    }
    const text = mistakeBrief(
      [
        { pattern: 'rounding', count: 3, lost: 4, topics: ['g_plane', 'g_line'] },
        { pattern: 'time', count: 2, lost: 1, topics: [] }
      ],
      (id) => names[id] ?? id
    )
    expect(text).toContain('Mistakes he keeps making in exams')
    expect(text).toContain(
      '- Early rounding: 3 times, 4 marks lost (Planes & intersections, Lines in 3D)'
    )
    expect(text).toContain('- Ran out of time: 2 times, 1 mark lost')
    expect(mistakeBrief([], (id) => id)).toBe('')
  })
})
