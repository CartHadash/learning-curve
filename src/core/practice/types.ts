/**
 * Practice sessions: problems posed one at a time on ideas he has learned, each with a model
 * solution committed when it is posed and shown only once the problem ends.
 */
import type { CodeSpec } from '../code/languages'
import type { Answer } from '../types'

/** recall: bring the idea up from a weak cue. discriminate: pick it over a look-alike.
 * compose: chain several ideas under load. */
export type ProblemMode = 'recall' | 'discriminate' | 'compose'

/** How much a hint gives away: nudge, pointer, key step, worked step. */
export type HintLevel = 1 | 2 | 3 | 4

export type ProblemVerdict = 'right' | 'wrong' | 'partial' | 'skipped'

export interface Problem {
  id: string
  sessionId: string
  /** 1, 2, 3… within the session. */
  seq: number
  /** The teacher message the problem belongs to. */
  messageSeq: number
  mode: ProblemMode
  kind: 'choice' | 'math' | 'explain' | 'code'
  prompt: string
  /** For code problems: the language, starter code and practice database. */
  code?: CodeSpec
  options?: string[]
  correctIndex?: number
  expectedLatex?: string
  sigFigs?: number
  /** Committed when posed; never shown to him while the problem is open. */
  modelSolution: string
  /** Graph ideas this problem practises. */
  targetIds: number[]
  /** The earlier problem this one retests. */
  retestOf?: string
  hints: Array<{ level: HintLevel; text: string }>
  answer?: Answer
  verdict?: ProblemVerdict
  /** Where a wrong or partial answer first went off. */
  firstBreak?: string
  /** What made a right answer work. */
  whatWorked?: string
  createdAt: string
  endedAt?: string
}

/** A problem as the window sees it: no model solution until the problem has ended. */
export type ProblemView = Omit<Problem, 'modelSolution'> & { modelSolution?: string }
