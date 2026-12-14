/** Dates as he sees them: on his Mac's clock, written YYYY-MM-DD. */

const pad = (n: number): string => String(n).padStart(2, '0')

/** The date on his Mac (local time), not in UTC: just after midnight it is already tomorrow. */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** A YYYY-MM-DD that names a real day (no 31 February). */
export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

/** The day a deadline falls on for him: an all-day date as it is, a timed one on his Mac's
 * clock (00:30 in Madrid is still the day before in UTC). */
export function dueDay(due: string): string {
  return due.length <= 10 ? due : localDate(new Date(due))
}

/** The locale dates are written in when no language is given: today's English. */
export const DEFAULT_LOCALE = 'en-GB'

/** A YYYY-MM-DD written the short way he reads it: "Tue 3 Dec" (in Russian, «пт, 4 дек.»). */
export function shortDay(day: string, locale: string = DEFAULT_LOCALE): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  })
}

/** Midnight at the start of `day` on his Mac, as an ISO time. */
export function startOfDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toISOString()
}
