/**
 * The scope the tutor suggests for a new paper, worked out on his Mac from what is already known:
 * a test coming up, topics where his marks are low, mistakes that keep coming back, and ideas
 * that are fading. No AI call is made for it.
 */
import type { ProficiencyLevel } from '../subjects/proficiency'
import type { PaperScope } from './types'

export interface ScopeEvidence {
  /** YYYY-MM-DD on his Mac. */
  today: string
  /** The final exams' first day (YYYY-MM-DD), or '' when not set. */
  examDate: string
  /** This subject's deadlines (any kind; only tests and exams count). */
  deadlines: Array<{ title: string; due: string }>
  topics: Array<{ id: string; name: string; level: ProficiencyLevel; score: number | null }>
  /** Topic ids that recurring mistakes came from. */
  mistakeTopics: string[]
  /** Fading ideas in this subject. */
  fading: number
}

export type ScopeReason =
  | { kind: 'test'; title: string; days: number }
  | { kind: 'finals'; days: number }
  | { kind: 'weak'; topics: string[] }
  | { kind: 'one'; topic: string; mistakes: boolean }
  | { kind: 'fading'; count: number }
  | { kind: 'fresh' }

export interface ScopeSuggestion {
  scope: PaperScope
  /** Topic names the paper should cover (none for a full mock). */
  topics: string[]
  reason: ScopeReason
}

/** A test this close, or the finals this close, makes a full mock the best practice. */
export const TEST_DAYS = 14
export const FINALS_DAYS = 30
/** A weak-spots paper covers at most this many topics. */
export const WEAK_MAX = 4
/** Fading ideas enough to suggest a full mock that brings them back. */
export const FADING_FROM = 3

/** A deadline title that names a sitting: test, exam, mock, quiz or paper (English and Russian). */
const SITTING = /\b(test|exam|examination|mock|quiz|paper)s?\b|экзамен|контрольн|тест/i

const dayNumber = (d: string): number => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000)
const daysFrom = (today: string, day: string): number => dayNumber(day) - dayNumber(today)

/** His weakest topics first: shaky by score, then ones his recurring mistakes come from. */
export function weakTopics(e: Pick<ScopeEvidence, 'topics' | 'mistakeTopics'>): string[] {
  const mistakes = new Set(e.mistakeTopics)
  const shaky = e.topics
    .filter((t) => t.level === 'shaky')
    .sort((a, b) => (a.score ?? 1) - (b.score ?? 1))
  const fromMistakes = e.topics.filter(
    (t) => mistakes.has(t.id) && t.level !== 'secure' && t.level !== 'shaky'
  )
  return [...shaky, ...fromMistakes].slice(0, WEAK_MAX).map((t) => t.name)
}

export function suggestScope(e: ScopeEvidence): ScopeSuggestion {
  const test = e.deadlines
    .filter((d) => SITTING.test(d.title))
    .map((d) => ({ title: d.title, days: daysFrom(e.today, d.due) }))
    .filter((d) => d.days >= 0 && d.days <= TEST_DAYS)
    .sort((a, b) => a.days - b.days)[0]
  if (test) return { scope: 'full', topics: [], reason: { kind: 'test', ...test } }
  if (e.examDate) {
    const days = daysFrom(e.today, e.examDate)
    if (days >= 0 && days <= FINALS_DAYS)
      return { scope: 'full', topics: [], reason: { kind: 'finals', days } }
  }
  const weak = weakTopics(e)
  if (weak.length >= 2)
    return { scope: 'weak', topics: weak, reason: { kind: 'weak', topics: weak } }
  if (weak.length === 1) {
    const t = e.topics.find((x) => x.name === weak[0])
    return {
      scope: 'topic',
      topics: weak,
      reason: { kind: 'one', topic: weak[0], mistakes: !!t && e.mistakeTopics.includes(t.id) }
    }
  }
  if (e.fading >= FADING_FROM)
    return { scope: 'full', topics: [], reason: { kind: 'fading', count: e.fading } }
  return { scope: 'full', topics: [], reason: { kind: 'fresh' } }
}
