import type { Session } from '../types'
import { isRunnable } from '../code/languages'
import type { IoMatch } from './io-test'

/**
 * Projects (v0.3.0): a lesson the learner finishes by making something. A project is a lesson
 * session with its project flag on, not a session kind of its own.
 */

/** What the finished project should be like, agreed in the chat before building starts. */
export interface DoneCard {
  title: string
  /** Three to six plain points; no marks, levels or criteria. */
  points: string[]
  /** The learner agreed to it (the tutor's call from the chat). */
  agreed: boolean
  /** 1 for the first proposal, one more for each change. */
  version: number
  /** Set on a version made after an agreed one: the card shows "Changed". */
  changed?: boolean
  /** The lesson message the latest version was set on, so the card shows there. */
  seq?: number
}

export interface ProjectFile {
  path: string
  content: string
  /** Written by the tutor and not yet edited by the learner. */
  given: boolean
  updatedAt: string
}

export type TestMatch = IoMatch

/** An input/output test: run the project with this input, compare the output. */
export interface ProjectTest {
  id: number
  name: string
  input: string
  expected: string
  match: TestMatch
  source: 'tutor' | 'student'
}

/** One item of a code project's scope: what it is and why this project needs it. */
export interface ScopeItem {
  name: string
  why?: string
}

/** The language sorted for this project: needed now, later, and safe to skip. */
export interface Scope {
  needed: ScopeItem[]
  later: ScopeItem[]
  skip: ScopeItem[]
}

/** Where the programming suggestion stands on a lesson: made at most once. */
export type ProjectOffer = 'none' | 'offered' | 'declined'

export const isProjectOffer = (v: unknown): v is ProjectOffer =>
  v === 'none' || v === 'offered' || v === 'declined'

/** What the renderer needs to show a project: its flag, card, scope and the offer's state. */
export interface ProjectView {
  isProject: boolean
  doneCard: DoneCard | null
  scope: Scope | null
  offer: ProjectOffer
}

/** What the window shows of a lesson's project; null for practice and setup, which have none. */
export function projectView(s: Session): ProjectView | null {
  if (s.kind !== 'lesson') return null
  return {
    isProject: s.isProject === true,
    doneCard: s.doneCard ?? null,
    scope: s.scope ?? null,
    offer: s.projectOffer ?? 'none'
  }
}

/**
 * A project may plan once its card has been agreed. A card changed after that still counts: he
 * asked for the change, and building carries on.
 */
export const cardAgreed = (card: DoneCard | null | undefined): boolean =>
  !!card && (card.agreed || card.changed === true)

/**
 * A language a code project can be built in: one his Mac runs, other than SQL, whose answers are
 * queries rather than programs. Git is not run at all.
 */
export const isProjectLanguage = (id: string | null | undefined): boolean =>
  !!id && id !== 'sql' && isRunnable(id)

/** Which project sections a lesson's instructions need: any project, and a code project. */
export function projectSections(s: Session): { project: boolean; programming: boolean } {
  const project = s.kind === 'lesson' && s.isProject === true
  return { project, programming: project && isProjectLanguage(s.codeLanguage) }
}

/**
 * The finished code project a new practice works on a copy of (12-16 design, "Practice"): the
 * newest finished project lesson that the practice's ideas came from, or else one in the
 * language its goal names. Null: today's practice problems.
 */
export function practiceProject(
  practice: { goal: string; fromLessons: ReadonlySet<string> },
  sessions: Session[],
  guess: (goal: string) => string | null
): Session | null {
  const done = sessions
    .filter(
      (s) =>
        s.kind === 'lesson' &&
        s.isProject === true &&
        s.phase === 'done' &&
        isProjectLanguage(s.codeLanguage)
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const language = guess(practice.goal)
  return (
    done.find((s) => practice.fromLessons.has(s.id)) ??
    (language ? done.find((s) => s.codeLanguage === language) : undefined) ??
    null
  )
}
