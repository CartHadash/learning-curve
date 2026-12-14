import { makeI18n } from '../../src/shared/i18n'
import { describe, expect, it } from 'vitest'
import {
  contextPercent,
  parsePlanUsage,
  parseUsageState,
  recordUsage,
  toPlanUsage,
  weeklyLabel,
  weeklyUsage,
  weekPercentFor,
  type PlanUsage
} from '../../src/core/usage/usage'

const at = (hhmm: string): Date => new Date(`2026-12-02T${hhmm}:00`)

describe('plan usage', () => {
  it('reads the SDK event: a fraction or a percentage, seconds or milliseconds', () => {
    const resets = at('18:30').getTime()
    expect(
      toPlanUsage({
        status: 'allowed',
        rateLimitType: 'five_hour',
        utilization: 0.42,
        resetsAt: resets / 1000
      })
    ).toEqual({ status: 'allowed', window: 'five_hour', percent: 42, resetsAt: resets })
    expect(toPlanUsage({ status: 'allowed_warning', utilization: 87 })).toEqual({
      status: 'allowed_warning',
      percent: 87
    })
  })
})

describe('contextPercent', () => {
  it('is how full Claude’s memory of the lesson is, or null without numbers', () => {
    expect(contextPercent(50_000, 200_000)).toBe(25)
    expect(contextPercent(250_000, 200_000)).toBe(100)
    expect(contextPercent(null, 200_000)).toBeNull()
    expect(contextPercent(10, null)).toBeNull()
  })
})

describe('parsePlanUsage', () => {
  it('reads back what was stored, 1% staying 1%, and refuses anything else', () => {
    expect(
      parsePlanUsage({ status: 'allowed', window: 'five_hour', percent: 1, resetsAt: 5 })
    ).toEqual({
      status: 'allowed',
      window: 'five_hour',
      percent: 1,
      resetsAt: 5
    })
    expect(parsePlanUsage({ status: 'nope' })).toBeNull()
    expect(parsePlanUsage('x')).toBeNull()
  })
})

describe('usage over time (review minors)', () => {
  it('a status-only event keeps the last known percentage for the same limit', async () => {
    const { mergePlanUsage } = await import('../../src/core/usage/usage')
    const prev = { status: 'allowed' as const, window: 'five_hour', percent: 42, resetsAt: 9e12 }
    expect(mergePlanUsage(prev, { status: 'allowed' })).toEqual(prev)
    expect(mergePlanUsage(prev, { status: 'allowed_warning' })).toEqual({
      ...prev,
      status: 'allowed_warning'
    })
    expect(mergePlanUsage(prev, { status: 'allowed', window: 'seven_day', percent: 5 })).toEqual({
      status: 'allowed',
      window: 'seven_day',
      percent: 5
    })
    expect(mergePlanUsage(null, { status: 'allowed' })).toEqual({ status: 'allowed' })
  })
})

describe('the weekly limit, kept apart from the others (small fixes 2026-12-03)', () => {
  const week = (percent: number, resetsAt?: number): PlanUsage => ({
    status: 'allowed',
    window: 'seven_day',
    percent,
    ...(resetsAt ? { resetsAt } : {})
  })
  const fiveHour = (percent: number): PlanUsage => ({
    status: 'allowed',
    window: 'five_hour',
    percent
  })

  it('keeps the last weekly figure while 5-hour reports come in', () => {
    let s = recordUsage(null, fiveHour(10))
    s = recordUsage(s, week(42))
    s = recordUsage(s, fiveHour(55))
    expect(weeklyUsage(s, at('16:00'))?.percent).toBe(42)
    expect(s.windows.five_hour.percent).toBe(55)
  })

  it('a status-only report updates the last limit reported, keeping its numbers', () => {
    const s = recordUsage(recordUsage(null, week(80)), { status: 'allowed_warning' })
    expect(weeklyUsage(s, at('16:00'))).toEqual({ ...week(80), status: 'allowed_warning' })
  })

  it('logs the weekly figure only for runs on his Claude login', () => {
    const s = recordUsage(null, week(42))
    expect(weekPercentFor('claude-sub', s, at('16:00'))).toBe(42)
    expect(weekPercentFor('claude-key', s, at('16:00'))).toBeNull()
    expect(weekPercentFor('openai', s, at('16:00'))).toBeNull()
    expect(weekPercentFor('claude-sub', null, at('16:00'))).toBeNull()
  })

  it('has no weekly figure before one is reported, or once that week has reset', () => {
    expect(weeklyUsage(recordUsage(null, fiveHour(10)), at('16:00'))).toBeNull()
    const s = recordUsage(null, week(42, at('12:00').getTime()))
    expect(weeklyUsage(s, at('16:00'))).toBeNull()
  })

  it('reads back what was stored, including the single figure older versions kept', () => {
    const s = recordUsage(null, week(42))
    expect(parseUsageState(JSON.parse(JSON.stringify(s)))).toEqual(s)
    expect(parseUsageState(week(42))).toEqual({
      windows: { seven_day: week(42) },
      last: 'seven_day'
    })
    expect(parseUsageState('nonsense')).toBeNull()
  })

  it('says how much of the week is used and when it resets', () => {
    const monday = new Date('2026-12-07T09:00:00').getTime()
    expect(weeklyLabel(week(42, monday), at('16:00'))).toBe('Weekly limit 42%, resets Mon')
    expect(weeklyLabel(week(42, at('18:30').getTime()), at('16:00'))).toBe(
      'Weekly limit 42%, resets 18:30'
    )
    expect(weeklyLabel({ ...week(100), status: 'rejected' }, at('16:00'))).toBe(
      'Weekly limit reached'
    )
  })

  it('names the reset day in Russian on a Russian screen (Task 5)', () => {
    const monday = new Date('2026-12-07T09:00:00').getTime()
    expect(weeklyLabel(week(42, monday), at('16:00'), makeI18n('ru').t, 'ru')).toMatch(/пн/)
  })
})
