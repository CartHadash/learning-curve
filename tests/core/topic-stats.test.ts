import { describe, expect, it } from 'vitest'
import { isGap, recurring, topicScore } from '../../src/core/marks/topic-stats'

const overall = [0, 12, 23, 35, 46, 58, 69]

describe('topicScore', () => {
  it('gives percent, grade and trend', () => {
    const s = topicScore(
      [
        { date: '2026-10-01', got: 10, max: 20 },
        { date: '2026-10-08', got: 12, max: 20 },
        { date: '2026-10-15', got: 18, max: 20 }
      ],
      overall
    )
    expect(s.percent).toBeCloseTo(66.67, 1)
    expect(s.grade).toBe(6)
    expect(s.trend).toBe('up')
    expect(s.attempts).toBe(3)
  })

  it('compares the recent third, rounded up, with the rest; small changes are flat', () => {
    const two = topicScore(
      [
        { date: '2026-10-02', got: 9, max: 10 },
        { date: '2026-10-01', got: 5, max: 10 }
      ],
      overall
    )
    expect(two.trend).toBe('up')
    const flat = topicScore(
      [
        { date: '2026-10-01', got: 7, max: 10 },
        { date: '2026-10-02', got: 7.5, max: 10 }
      ],
      overall
    )
    expect(flat.trend).toBe('flat')
    const down = topicScore(
      [
        { date: '2026-10-01', got: 9, max: 10 },
        { date: '2026-10-02', got: 9, max: 10 },
        { date: '2026-10-03', got: 9, max: 10 },
        { date: '2026-10-04', got: 2, max: 10 }
      ],
      overall
    )
    // Four attempts: the recent third, rounded up, is the last two (55%) against 90%.
    expect(down.trend).toBe('down')
  })

  it('without boundaries or attempts there is no level or trend', () => {
    expect(topicScore([{ date: '2026-10-01', got: 5, max: 10 }], null)).toMatchObject({
      percent: 50,
      grade: null,
      trend: null
    })
    expect(topicScore([], overall)).toEqual({
      percent: null,
      grade: null,
      trend: null,
      attempts: 0
    })
  })
})

describe('isGap', () => {
  it('needs understood and a low score or a recent struggle', () => {
    expect(isGap({ understood: true, percent: 50, grade6: 58, struggledRecently: false })).toBe(
      true
    )
    expect(isGap({ understood: true, percent: 70, grade6: 58, struggledRecently: false })).toBe(
      false
    )
    expect(isGap({ understood: true, percent: 70, grade6: 58, struggledRecently: true })).toBe(true)
    expect(isGap({ understood: true, percent: null, grade6: null, struggledRecently: true })).toBe(
      true
    )
    expect(isGap({ understood: false, percent: 10, grade6: 58, struggledRecently: true })).toBe(
      false
    )
    expect(isGap({ understood: true, percent: 10, grade6: null, struggledRecently: false })).toBe(
      false
    )
  })
})

describe('recurring', () => {
  it('counts patterns in the last 60 days, needing two', () => {
    const r = recurring(
      [
        { pattern: 'rounding', lost: 1, date: '2026-11-10', topicId: 'g_plane' },
        { pattern: 'rounding', lost: 2, date: '2026-10-01', topicId: 'g_line' },
        { pattern: 'sign', lost: 3, date: '2026-11-01', topicId: null },
        { pattern: 'sign', lost: 1, date: '2026-09-18', topicId: null },
        { pattern: 'time', lost: 4, date: '2026-11-15', topicId: null },
        { pattern: 'time', lost: 1, date: '2026-11-16T09:00:00Z', topicId: 'c_der' },
        { pattern: 'time', lost: 1, date: '2026-11-17', topicId: null }
      ],
      '2026-11-18'
    )
    expect(r).toEqual([
      { pattern: 'time', count: 3, lost: 6, topics: ['c_der'] },
      { pattern: 'rounding', count: 2, lost: 3, topics: ['g_plane', 'g_line'] }
    ])
  })
})
