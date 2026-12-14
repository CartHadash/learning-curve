import { describe, expect, it } from 'vitest'
import {
  addDays,
  dueOf,
  fadingIdeas,
  isClearlyOverdue,
  nextReview,
  reviewLine,
  reviewSummary,
  type ReviewState
} from '../../src/core/review/schedule'

const TODAY = '2026-12-10'

describe('nextReview', () => {
  it('doubles after each right answer, from a week, up to 120 days', () => {
    const a = nextReview(null, 'right', TODAY)!
    expect(a).toEqual({
      intervalDays: 14,
      due: '2026-12-24',
      lastReviewed: TODAY,
      lastVerdict: 'right'
    })
    const b = nextReview(a, 'right', '2026-12-24')!
    expect(b.intervalDays).toBe(28)
    const big: ReviewState = { ...b, intervalDays: 112 }
    expect(nextReview(big, 'right', TODAY)!.intervalDays).toBe(120)
  })

  it('a miss or a partly right answer brings it back in 3 days; a skip changes nothing', () => {
    const a = nextReview(null, 'right', TODAY)!
    expect(nextReview(a, 'wrong', TODAY)).toMatchObject({ intervalDays: 3, due: '2026-12-13' })
    expect(nextReview(a, 'partial', TODAY)).toMatchObject({
      intervalDays: 3,
      lastVerdict: 'partial'
    })
    expect(nextReview(a, 'skipped', TODAY)).toBeNull()
  })
})

describe('several answers on one day', () => {
  it('only the first right answer of a day doubles; a miss that day still counts', () => {
    const a = nextReview(null, 'right', TODAY)!
    // Three right answers in one practice don't send it away for months.
    expect(nextReview(a, 'right', TODAY)).toMatchObject({ intervalDays: 14, due: '2026-12-24' })
    const miss = nextReview(a, 'wrong', TODAY)!
    expect(miss).toMatchObject({ intervalDays: 3, due: '2026-12-13' })
    // A right answer later the same day doesn't undo the miss.
    expect(nextReview(miss, 'right', TODAY)).toMatchObject({ intervalDays: 3, due: '2026-12-13' })
  })
})

describe('dueOf and fadingIdeas', () => {
  it('a never-reviewed idea is due a week after the day it was learned, on his Mac', () => {
    // 23:30 local time on 1 December, written as UTC the way the database keeps it.
    const created = new Date(2026, 11, 1, 23, 30).toISOString()
    expect(dueOf({ createdAt: created }, undefined)).toBe('2026-12-08')
    const state: ReviewState = {
      intervalDays: 3,
      due: '2026-12-20',
      lastReviewed: null,
      lastVerdict: null
    }
    expect(dueOf({ createdAt: created }, state)).toBe('2026-12-20')
  })

  it('lists ideas whose day has come, most overdue first', () => {
    const at = (day: string): string => new Date(`${day}T12:00:00`).toISOString()
    const ideas = [
      { id: 1, createdAt: at('2026-12-02') }, // due 9 Dec: fading
      { id: 2, createdAt: at('2026-11-20') }, // due 27 Nov: most overdue
      { id: 3, createdAt: at('2026-12-05') }, // due 12 Dec: not yet
      { id: 4, createdAt: at('2026-11-01') }, // reviewed: due 15 Dec
      { id: 5, createdAt: at('2026-12-03') } // due today: comes back today
    ]
    const states = new Map<number, ReviewState>([
      [4, { intervalDays: 14, due: '2026-12-15', lastReviewed: '2026-12-01', lastVerdict: 'right' }]
    ])
    expect(fadingIdeas(ideas, states, TODAY)).toEqual([2, 1, 5])
  })
})

describe('addDays', () => {
  it('counts calendar days, even across a clock change', () => {
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
  })
})

describe('reviewLine and reviewSummary', () => {
  it('about a minute an idea, five at most', () => {
    expect(reviewLine(3)).toEqual({ count: 3, minutes: 3 })
    expect(reviewLine(12)).toEqual({ count: 12, minutes: 5 })
  })

  it('says how many held and when the rest come back', () => {
    expect(reviewSummary(['right', 'right', 'right'])).toBe('All 3 still solid.')
    expect(reviewSummary(['right', 'right', 'right', 'right', 'wrong'])).toBe(
      '4 of 5 still solid; 1 comes back in 3 days.'
    )
    expect(reviewSummary(['wrong', 'partial'])).toBe(
      'None of the 2 held this time; they come back in 3 days.'
    )
    expect(reviewSummary(['right', 'skipped', 'wrong'])).toBe(
      '1 of 3 still solid; 1 comes back in 3 days; 1 skipped.'
    )
  })
})

describe('isClearlyOverdue', () => {
  it("only once a week (or the idea's own gap, if longer) has passed since its review day", () => {
    expect(isClearlyOverdue('2026-12-01', 3, '2026-12-08')).toBe(false)
    expect(isClearlyOverdue('2026-12-01', 3, '2026-12-09')).toBe(true)
    expect(isClearlyOverdue('2026-12-01', 20, '2026-12-09')).toBe(false)
    expect(isClearlyOverdue('2026-12-01', 20, '2026-12-22')).toBe(true)
  })
})
