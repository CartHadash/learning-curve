/**
 * How he stands on a topic (spec §5.3): his percentage over every scored attempt, the level that
 * reaches against the overall grade boundaries, and a trend (the recent third of attempts against
 * the earlier ones, ±8 points). Plus the gap rule and which mistakes keep coming back (§5.4).
 */
import type { RecurringMistake } from './types'

export const TREND_POINTS = 8
export const RECENT_DAYS = 60
export const RECURRING_MIN = 2

type Attempt = { date: string; got: number; max: number }

const pct = (a: Attempt[]): number | null => {
  const max = a.reduce((n, x) => n + x.max, 0)
  return max > 0 ? (a.reduce((n, x) => n + x.got, 0) / max) * 100 : null
}

/** `overall` is the overall boundary's lowest percentage for grades 1→7, or null if unknown. */
export function topicScore(
  attempts: Attempt[],
  overall: number[] | null
): {
  percent: number | null
  grade: number | null
  trend: 'up' | 'down' | 'flat' | null
  attempts: number
} {
  const a = attempts.filter((x) => x.max > 0).sort((x, y) => x.date.localeCompare(y.date))
  const percent = pct(a)
  let grade: number | null = null
  if (percent !== null && overall?.length) {
    for (let g = overall.length; g >= 1; g--)
      if (percent >= overall[g - 1]) {
        grade = g
        break
      }
  }
  let trend: 'up' | 'down' | 'flat' | null = null
  if (a.length >= 2) {
    const k = Math.ceil(a.length / 3)
    const recent = pct(a.slice(-k))!
    const earlier = pct(a.slice(0, -k))!
    const d = recent - earlier
    trend = d >= TREND_POINTS ? 'up' : d <= -TREND_POINTS ? 'down' : 'flat'
  }
  return { percent, grade, trend, attempts: a.length }
}

/** An exam-execution gap: he understands the topic from lessons, but scores below the grade-6
 * line on it, or struggled with it on a recent teacher-marked paper. */
export function isGap(t: {
  understood: boolean
  percent: number | null
  grade6: number | null
  struggledRecently: boolean
}): boolean {
  if (!t.understood) return false
  if (t.struggledRecently) return true
  return t.percent !== null && t.grade6 !== null && t.percent < t.grade6
}

/** The day `days` before `today` (YYYY-MM-DD). */
export function daysBefore(today: string, days: number): string {
  const d = new Date(`${today.slice(0, 10)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

/** Patterns recorded at least `min` times on papers dated in the last `days` days, the most
 * frequent first (then the most marks lost). */
export function recurring(
  mistakes: Array<{ pattern: string; lost: number; date: string; topicId: string | null }>,
  today: string,
  days = RECENT_DAYS,
  min = RECURRING_MIN
): RecurringMistake[] {
  const from = daysBefore(today, days)
  const by = new Map<string, RecurringMistake>()
  for (const m of mistakes) {
    if (m.date.slice(0, 10) < from) continue
    const r = by.get(m.pattern) ?? { pattern: m.pattern, count: 0, lost: 0, topics: [] }
    r.count++
    r.lost += m.lost
    if (m.topicId && !r.topics.includes(m.topicId)) r.topics.push(m.topicId)
    by.set(m.pattern, r)
  }
  return [...by.values()]
    .filter((r) => r.count >= min)
    .sort((a, b) => b.count - a.count || b.lost - a.lost)
}
