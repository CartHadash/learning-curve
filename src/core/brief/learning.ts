/**
 * What he has been learning, as the brief reads it (teaching quality design §4): yesterday's
 * ideas, what is fading, the lesson he has open, the idea to start next. Pure rules; the main
 * process gathers the input.
 */
import { localDate } from '../common/dates'
import { displayTitle } from '../lesson/lesson-name'
import { addDays } from '../review/schedule'
import type { Session } from '../types'

export interface LearningView {
  /** One day's ideas, oldest first: yesterday's, else the latest earlier day of the seven. */
  learned: { day: string; names: string[] } | null
  /** All fading ideas counted; up to two names, most overdue first. */
  fading: { count: number; names: string[] }
  openLesson: {
    name: string
    /** null while probing or planning (or teaching with no plan). */
    step: { n: number; total: number; title: string } | null
    /** Touched (updatedAt) on today − 7 or later. */
    recent: boolean
  } | null
  nextIdea: string | null
  examTools: boolean
}

export interface LearningInput {
  today: string
  /** Ideas with their local day; days outside today − 7 … today − 1 are ignored. */
  ideas: Array<{ name: string; day: string }>
  fading: { count: number; names: string[] }
  /** Active sessions, newest updated first (as listActiveSessions gives them). */
  lessons: readonly Session[]
  nextIdea: string | null
  examTools: boolean
}

export type SmallThing = 'continue' | 'review' | 'next'

/** An idea's name: the short one Claude gave it, else the first sentence of its text. */
export function ideaName(p: { name?: string | null; text: string }): string {
  return displayTitle({ title: p.text, shortTitle: p.name })
}

function openLessonOf(lessons: readonly Session[], today: string): LearningView['openLesson'] {
  const s = lessons.find((l) => l.kind === 'lesson' && l.phase !== 'done' && !l.archivedAt)
  if (!s) return null
  let step: NonNullable<LearningView['openLesson']>['step'] = null
  const plan = s.plan
  if (s.phase === 'teaching' && plan && plan.length > 0) {
    const at = plan.findIndex((n) => n.id === s.currentNodeId)
    const done = plan.filter((n) => n.status === 'done').length
    const n = at >= 0 ? at + 1 : Math.min(done + 1, plan.length)
    step = { n, total: plan.length, title: plan[n - 1].title }
  }
  return {
    name: displayTitle(s),
    step,
    recent: localDate(new Date(s.updatedAt)) >= addDays(today, -7)
  }
}

export function learningView(input: LearningInput): LearningView {
  const from = addDays(input.today, -7)
  const to = addDays(input.today, -1)
  const days = input.ideas.filter((i) => i.day >= from && i.day <= to)
  let learned: LearningView['learned'] = null
  if (days.length > 0) {
    const day = days.reduce((a, i) => (i.day > a ? i.day : a), days[0].day)
    learned = { day, names: days.filter((i) => i.day === day).map((i) => i.name) }
  }
  return {
    learned,
    fading: input.fading,
    openLesson: openLessonOf(input.lessons, input.today),
    nextIdea: input.nextIdea,
    examTools: input.examTools
  }
}

/** A view with nothing in it, for when his learning can't be read. */
export function emptyLearningView(examTools: boolean): LearningView {
  return {
    learned: null,
    fading: { count: 0, names: [] },
    openLesson: null,
    nextIdea: null,
    examTools
  }
}

/** The one small thing worth suggesting, if any. */
export function smallThing(l: LearningView): SmallThing | null {
  if (l.openLesson?.recent) return 'continue'
  if (l.fading.count >= 5) return 'review'
  if (l.nextIdea) return 'next'
  if (l.fading.count > 0) return 'review'
  return null
}

export function isEmptyDay(l: LearningView): boolean {
  return l.learned === null && l.fading.count === 0 && l.openLesson === null && l.nextIdea === null
}

/** A phrasing pick that holds all day and changes between days (FNV-1a over day and line). */
export function variantIndex(day: string, line: string, count: number): number {
  let h = 0x811c9dc5
  for (const ch of `${day}|${line}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0
  return h % count
}
