/**
 * "This week" on the start screen (start screen design 2026-12-04, goal 5): Monday to Sunday of
 * the week today falls in, with how many sessions (lessons, practices and reviews) he started,
 * how many answers he gave and how many new ideas he learned each day, on the days his Mac
 * says.
 */
import { localDate } from '../common/dates'
import { addDays } from '../review/schedule'

export interface WeekDay {
  /** YYYY-MM-DD. */
  day: string
  sessions: number
  /** Answers he gave that day, right or not: what the day's pile of sand is made of (new look, batch 4). */
  answers: number
  newIdeas: number
  /** Minutes studied that day, by the study clock (run 3); days before the clock have none. */
  minutes: number
  /** Later than today. */
  future: boolean
  today: boolean
}

/** The day a stored time falls on: a bare date as it is, a full time on his Mac's calendar. */
function dayOf(createdAt: string): string {
  return createdAt.length <= 10 ? createdAt : localDate(new Date(createdAt))
}

/** Monday of the week `day` falls in. */
function mondayOf(day: string): string {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay() // 0 is Sunday
  return addDays(day, -((weekday + 6) % 7))
}

export function weekOf(
  today: string,
  sessions: Array<{ createdAt: string }>,
  ideas: Array<{ createdAt: string }>,
  answers: Array<{ createdAt: string }> = [],
  minutes: ReadonlyMap<string, number> = new Map()
): WeekDay[] {
  const monday = mondayOf(today)
  const count = (rows: Array<{ createdAt: string }>): Map<string, number> => {
    const by = new Map<string, number>()
    for (const r of rows) {
      const d = dayOf(r.createdAt)
      by.set(d, (by.get(d) ?? 0) + 1)
    }
    return by
  }
  const s = count(sessions)
  const i = count(ideas)
  const a = count(answers)
  return Array.from({ length: 7 }, (_, n) => {
    const day = addDays(monday, n)
    return {
      day,
      sessions: s.get(day) ?? 0,
      answers: a.get(day) ?? 0,
      newIdeas: i.get(day) ?? 0,
      minutes: minutes.get(day) ?? 0,
      future: day > today,
      today: day === today
    }
  })
}

/** The week's total: days with at least one session, sessions, answers, new ideas. */
export function weekTotals(days: WeekDay[]): {
  days: number
  sessions: number
  answers: number
  newIdeas: number
  minutes: number
} {
  return {
    minutes: days.reduce((n, d) => n + d.minutes, 0),
    days: days.filter((d) => d.sessions > 0).length,
    sessions: days.reduce((n, d) => n + d.sessions, 0),
    answers: days.reduce((n, d) => n + d.answers, 0),
    newIdeas: days.reduce((n, d) => n + d.newIdeas, 0)
  }
}

/** A day's bar, in the drawing's units: an hour reaches the faint line, and the bar stops at the top. */
export const BAR = { empty: 3, base: 6, hour: 24, full: 34 } as const

/**
 * How tall a day's bar is. A day he studied always shows a bar; each minute adds to it, an hour
 * reaching the hour line. A quiet day and a day to come are level.
 */
export function barHeight(
  d: Pick<WeekDay, 'sessions' | 'answers' | 'newIdeas' | 'minutes' | 'future'>
): number {
  if (d.future || (!d.sessions && !d.answers && !d.newIdeas && !d.minutes)) return BAR.empty
  return Math.min(BAR.full, BAR.base + ((BAR.hour - BAR.base) * d.minutes) / 60)
}
