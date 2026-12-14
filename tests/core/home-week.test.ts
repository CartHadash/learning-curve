import { afterEach, describe, expect, it } from 'vitest'
import { BAR, barHeight, weekOf, weekTotals } from '../../src/core/home/week'

const zone = process.env.TZ
afterEach(() => {
  process.env.TZ = zone
})

describe('weekOf', () => {
  it('is Monday to Sunday of the week today falls in', () => {
    // 2026-12-04 is a Friday.
    const days = weekOf('2026-12-04', [], [])
    expect(days.map((d) => d.day)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06'
    ])
    expect(days.filter((d) => d.today).map((d) => d.day)).toEqual(['2026-12-04'])
    expect(days.filter((d) => d.future).map((d) => d.day)).toEqual(['2026-12-05', '2026-12-06'])
  })

  it('starts on Monday when today is Sunday or Monday', () => {
    expect(weekOf('2026-12-06', [], [])[0].day).toBe('2026-11-30')
    expect(weekOf('2026-11-30', [], [])[0].day).toBe('2026-11-30')
  })

  it('counts sessions and new ideas on the day his Mac says', () => {
    process.env.TZ = 'Europe/Madrid'
    // 23:30 UTC on 1 December is already 2 December in Madrid.
    const days = weekOf(
      '2026-12-04',
      [{ createdAt: '2026-12-01T22:30:00Z' }, { createdAt: '2026-12-01T23:30:00Z' }],
      [{ createdAt: '2026-12-02T10:00:00Z' }, { createdAt: '2026-11-20T10:00:00Z' }]
    )
    const by = Object.fromEntries(days.map((d) => [d.day, d]))
    expect(by['2026-12-01'].sessions).toBe(1)
    expect(by['2026-12-02'].sessions).toBe(1)
    expect(by['2026-12-02'].newIdeas).toBe(1)
    // Outside the week: not counted anywhere.
    expect(days.reduce((n, d) => n + d.newIdeas, 0)).toBe(1)
  })
})

describe('weekTotals', () => {
  it('counts only days with a session as days', () => {
    const days = weekOf(
      '2026-12-04',
      [{ createdAt: '2026-11-30T10:00:00' }, { createdAt: '2026-11-30T12:00:00' }],
      [{ createdAt: '2026-12-01T10:00:00' }]
    )
    expect(weekTotals(days)).toEqual({ days: 1, sessions: 2, answers: 0, newIdeas: 1, minutes: 0 })
  })
})

describe('answers and piles (new look, batch 4)', () => {
  it('counts the answers he gave on the day his Mac says, and none when not told', () => {
    process.env.TZ = 'Europe/Madrid'
    const days = weekOf(
      '2026-12-04',
      [{ createdAt: '2026-12-01T10:00:00Z' }],
      [],
      [
        { createdAt: '2026-12-01T22:30:00Z' },
        { createdAt: '2026-12-01T23:30:00Z' },
        { createdAt: '2026-12-02T09:00:00Z' },
        { createdAt: '2026-11-20T10:00:00Z' }
      ]
    )
    const by = Object.fromEntries(days.map((d) => [d.day, d.answers]))
    expect(by['2026-12-01']).toBe(1)
    expect(by['2026-12-02']).toBe(2)
    expect(weekTotals(days).answers).toBe(3)
    expect(weekOf('2026-12-04', [], []).every((d) => d.answers === 0)).toBe(true)
  })

  it("a bar grows with the day's minutes: an hour reaches the hour line, and it stops at the top", () => {
    const day = { sessions: 1, answers: 0, newIdeas: 0, minutes: 0, future: false }
    // A day he studied always shows, even one from before the study clock.
    expect(barHeight(day)).toBe(BAR.base)
    expect(barHeight({ ...day, minutes: 60 })).toBe(BAR.hour)
    expect(barHeight({ ...day, minutes: 30 })).toBe((BAR.base + BAR.hour) / 2)
    expect(barHeight({ ...day, minutes: 500 })).toBe(BAR.full)
    expect(barHeight({ ...day, sessions: 0, minutes: 5 })).toBeGreaterThan(BAR.base)
    expect(barHeight({ ...day, sessions: 0 })).toBe(BAR.empty)
  })

  it('takes the minutes the study clock counted for each day', () => {
    const days = weekOf('2026-12-04', [], [], [], new Map([['2026-12-02', 25]]))
    expect(days.find((d) => d.day === '2026-12-02')!.minutes).toBe(25)
    expect(weekTotals(days).minutes).toBe(25)
  })

  it('a quiet day and a day to come are level, and lower than any day he studied', () => {
    const quiet = { sessions: 0, answers: 0, newIdeas: 0, minutes: 0, future: false }
    expect(barHeight(quiet)).toBe(BAR.empty)
    expect(barHeight({ sessions: 2, answers: 9, newIdeas: 1, minutes: 30, future: true })).toBe(
      BAR.empty
    )
    expect(BAR.empty).toBeLessThan(BAR.base)
  })
})
