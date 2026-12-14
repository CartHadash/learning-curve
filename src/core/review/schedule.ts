/**
 * When an idea comes back for review (final-version design §8): a week after it was learned,
 * then twice as long after each right answer (up to 120 days), and back in 3 days after a miss.
 * Days are calendar days on his Mac. Pure, for tests.
 */
import { localDate } from '../common/dates'
import { tEn, type TFunction } from '../../shared/i18n'

export const FIRST_DAYS = 7
export const MISS_DAYS = 3
export const MAX_DAYS = 120
/** Ideas in one review. */
export const REVIEW_SIZE = 5

export type ReviewVerdict = 'right' | 'wrong' | 'partial' | 'skipped'

export interface ReviewState {
  intervalDays: number
  /** YYYY-MM-DD: the day it is due again. */
  due: string
  lastReviewed: string | null
  lastVerdict: string | null
}

/** Calendar arithmetic on YYYY-MM-DD (done in UTC, so a clock change can't shift a day). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function nextReview(
  prev: ReviewState | null,
  verdict: ReviewVerdict,
  today: string
): ReviewState | null {
  if (verdict === 'skipped') return null
  // Several right answers in one sitting count once, and don't undo a miss from earlier that day.
  if (verdict === 'right' && prev?.lastReviewed === today) return prev
  const intervalDays =
    verdict === 'right' ? Math.min(MAX_DAYS, (prev?.intervalDays ?? FIRST_DAYS) * 2) : MISS_DAYS
  return {
    intervalDays,
    due: addDays(today, intervalDays),
    lastReviewed: today,
    lastVerdict: verdict
  }
}

/** The day an idea is due: its stored day, or a week after the day it was learned. */
export function dueOf(idea: { createdAt: string }, state: ReviewState | undefined): string {
  if (state) return state.due
  const learned = idea.createdAt.length <= 10 ? idea.createdAt : localDate(new Date(idea.createdAt))
  return addDays(learned, FIRST_DAYS)
}

/**
 * Clearly overdue (knowledge graph design 2026-12-02): a week, or the idea's own gap if that is
 * longer, has passed since its review day. Only then is its dot drawn faint, so most of the graph
 * stays lit; review scheduling itself still starts on the due day.
 */
export function isClearlyOverdue(due: string, intervalDays: number, today: string): boolean {
  return today > addDays(due, Math.max(7, intervalDays))
}

/** An idea is fading from its due day on: a miss "comes back in 3 days" means on that day. */
export function isFading(due: string, today: string): boolean {
  return due <= today
}

/** Ideas whose day has come, most overdue first (then by id). */
export function fadingIdeas(
  ideas: Array<{ id: number; createdAt: string }>,
  states: ReadonlyMap<number, ReviewState>,
  today: string
): number[] {
  return ideas
    .map((i) => ({ id: i.id, due: dueOf(i, states.get(i.id)) }))
    .filter((i) => isFading(i.due, today))
    .sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id)
    .map((i) => i.id)
}

/** Home's review line: how many are fading and about how long a review takes. */
export function reviewLine(count: number): { count: number; minutes: number } {
  return { count, minutes: Math.min(count, REVIEW_SIZE) }
}

/**
 * The line at the end of a review, e.g. "4 of 5 still solid; 1 comes back in 3 days." Its words
 * come from the dictionaries (`graph.review_summary.*`); `t` is the screen's, English by default.
 */
export function reviewSummary(verdicts: ReviewVerdict[], t: TFunction = tEn): string {
  const n = verdicts.length
  const solid = verdicts.filter((v) => v === 'right').length
  const missed = verdicts.filter((v) => v === 'wrong' || v === 'partial').length
  const skipped = verdicts.filter((v) => v === 'skipped').length
  const days = MISS_DAYS
  if (solid === n) return t('graph.review_summary.all_solid', { count: n })
  if (solid === 0 && missed === n) return t('graph.review_summary.none_held', { count: n, days })
  const vars = { count: solid, total: n, missed, skipped, days }
  if (missed && skipped) return t('graph.review_summary.some_both', vars)
  if (missed) return t('graph.review_summary.some_missed', vars)
  return t('graph.review_summary.some_skipped', vars)
}
