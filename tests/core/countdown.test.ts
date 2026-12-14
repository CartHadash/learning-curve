import { describe, expect, it } from 'vitest'
import { countdownLabel, fadingBySubject } from '../../src/core/today/countdown'

describe('countdownLabel', () => {
  it('counts the days left', () => {
    expect(countdownLabel('2026-12-02', '2026-12-02')).toBe('today')
    expect(countdownLabel('2026-12-03', '2026-12-02')).toBe('tomorrow')
    expect(countdownLabel('2027-01-12', '2026-12-02')).toBe('in 41 days')
    expect(countdownLabel('2026-11-30', '2026-12-02')).toBe('2 days ago')
  })
})

describe('fadingBySubject', () => {
  it('groups fading ideas by subject, most overdue first, five at most', () => {
    const ideas = [
      { id: 1, text: 'chain rule', subjectId: 'math', fading: true, due: '2026-11-20' },
      { id: 2, text: 'product rule', subjectId: 'math', fading: true, due: '2026-11-10' },
      { id: 3, text: 'not fading', subjectId: 'math', fading: false, due: '2026-12-20' },
      { id: 4, text: 'TCP', subjectId: 'cs', fading: true, due: '2026-11-01' },
      { id: 5, text: 'no subject', subjectId: null, fading: true, due: '2026-11-01' },
      ...[6, 7, 8, 9, 10].map((id) => ({
        id,
        text: `m${id}`,
        subjectId: 'math',
        fading: true,
        due: '2026-11-25'
      }))
    ]
    const by = fadingBySubject(ideas)
    expect(by.math.map((i) => i.id)).toEqual([2, 1, 6, 7, 8])
    expect(by.cs).toEqual([{ id: 4, text: 'TCP' }])
    expect(Object.keys(by).sort()).toEqual(['cs', 'math'])
  })
})
