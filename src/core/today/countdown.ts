/**
 * The exam countdown (study tools design §7): how many days are left before a deadline, and which
 * ideas of its subject are fading, so the time left goes on what is slipping first.
 */
import { tEn, type TFunction } from '../../shared/i18n'

const DAY = 86_400_000
const utc = (d: string): number => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))

/** Whole days from `today` to `due` (both YYYY-MM-DD): 0 today, 1 tomorrow, negative if past. */
export function daysUntil(due: string, today: string): number {
  return Math.round((utc(due) - utc(today)) / DAY)
}

export function countdownLabel(due: string, today: string, t: TFunction = tEn): string {
  const days = daysUntil(due, today)
  if (days === 0) return t('library.countdown.today')
  if (days === 1) return t('library.countdown.tomorrow')
  if (days < 0)
    return days === -1
      ? t('library.countdown.yesterday')
      : t('library.countdown.days_ago', { count: -days })
  return t('library.countdown.in_days', { count: days })
}

export const FADING_PER_SUBJECT = 5

/** Fading ideas by subject id, most overdue first, at most five each. */
export function fadingBySubject(
  ideas: Array<{
    id: number
    text: string
    subjectId?: string | null
    fading?: boolean
    due?: string
  }>
): Record<string, Array<{ id: number; text: string }>> {
  const out: Record<string, Array<{ id: number; text: string; due: string }>> = {}
  for (const i of ideas) {
    if (!i.fading || !i.subjectId) continue
    ;(out[i.subjectId] ??= []).push({ id: i.id, text: i.text, due: i.due ?? '' })
  }
  return Object.fromEntries(
    Object.entries(out).map(([k, list]) => [
      k,
      list
        .sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id)
        .slice(0, FADING_PER_SUBJECT)
        .map(({ id, text }) => ({ id, text }))
    ])
  )
}
