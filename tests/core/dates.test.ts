import { afterEach, describe, expect, it } from 'vitest'
import { isRealDate, localDate, shortDay, startOfDay } from '../../src/core/common/dates'

const zone = process.env.TZ
afterEach(() => {
  process.env.TZ = zone
})

describe('localDate', () => {
  it('is the date on his Mac, not in UTC', () => {
    process.env.TZ = 'Europe/Madrid'
    // 00:30 on 1 December in Madrid is still 30 November in UTC.
    expect(localDate(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12-01')
  })
})

describe('isRealDate', () => {
  it('refuses impossible days', () => {
    expect(isRealDate('2026-02-31')).toBe(false)
    expect(isRealDate('2026-13-01')).toBe(false)
    expect(isRealDate('1 May 2026')).toBe(false)
    expect(isRealDate('2028-02-29')).toBe(true)
    expect(isRealDate('2026-05-01')).toBe(true)
  })
})

describe('shortDay in Russian (Russian version, Task 5)', () => {
  it('keeps the English form by default', () => {
    expect(shortDay('2026-12-04')).toBe('Fri 4 Dec')
  })

  it('writes the weekday and month in Russian', () => {
    const s = shortDay('2026-12-04', 'ru')
    expect(s).toMatch(/пт/)
    expect(s).toMatch(/дек/)
  })
})

describe('startOfDay', () => {
  it('is local midnight of the day', () => {
    const d = new Date(startOfDay('2026-12-05'))
    expect(d.getHours()).toBe(0)
    expect(d.getMinutes()).toBe(0)
    expect(d.getDate()).toBe(5)
    expect(localDate(d)).toBe('2026-12-05')
  })
})
