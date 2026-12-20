import type { TraceAnswer } from './code/trace'
import type { CodeRun, CodeSpec } from './code/languages'
import type { ErrorCode } from './engine/errors'
import type { DoneCard, ProjectOffer, Scope } from './project/project'
/**
 * Shared domain types for Learning Curve.
 * Plain TypeScript: no Electron, React or Node imports, so main, renderer and tests can all use them.
 */

/** Where a teaching session is in its probe → plan → teach flow (spec §5.1). */
export type Phase = 'probing' | 'planning' | 'teaching' | 'done'

/** What the probe found for one strand the goal depends on. */
export interface ProbeStrand {
  name: string
  /** What he reliably gets right. */
  floor: string
  /** Where he starts getting it wrong or doesn't know. */
  ceiling: string
  misconceptions: string[]
  /** What the lesson should build on (older lessons only: no longer asked for). */
  buildFrom?: string
}

export interface ProbeSummary {
  goal: string
  strands: ProbeStrand[]
  /** The tutor's rough guess at the minutes the whole lesson needs (sittings, 2026-12-15). */
  minutes?: number
}

/** The tutor's suggestion of a voice that suits this lesson better, while the plan waits. */
export interface StyleTip {
  /** A built-in voice id, such as `exam-coach`. */
  voice: string
  /** One sentence for him on why. */
  reason: string
}

export interface PlanNode {
  id: string
  title: string
  dependsOn: string[]
  status: 'todo' | 'current' | 'done'
}

export interface Session {
  id: string
  title: string
  goal: string
  phase: Phase
  /** The Agent SDK session id, used to resume the conversation. Null before the first turn or after a reset. */
  sdkSessionId: string | null
  probe: ProbeSummary | null
  plan: PlanNode[] | null
  currentNodeId: string | null
  model: string
  /** How hard Claude thinks before each reply (see core/lesson-options). */
  effort: string
  /**
   * A teaching lesson, a practice session (problems on ideas he has learned), or the first-run
   * setup conversation, which reuses lesson storage but is never shown as a lesson.
   */
  kind: 'lesson' | 'practice' | 'setup'
  /** For practice: the graph ideas it works on (empty for lessons). */
  targets: number[]
  /** A practice session that reviews fading ideas, one short problem each. */
  review?: boolean
  /** The short name Claude gave the lesson (name_lesson); null until it has one. */
  shortTitle?: string | null
  /**
   * The persona this lesson teaches in (tutor personas design 2026-12-03): a built-in id or
   * `file:<name>.md`; null for his default. Replaces the older guided/socratic style.
   */
  persona?: string | null
  /** He started it from his own words: the start box or a floating idea (sittings, 2026-12-15). */
  ownStart?: boolean
  /** The programming language the lesson teaches, as its plan named it (null: none named). */
  codeLanguage?: string | null
  /** A project: a lesson the learner finishes by making something (v0.3.0). */
  isProject?: boolean
  /** A code project's scope: what of the language it needs, later, or can skip. */
  scope?: Scope | null
  /** The agreed picture of the finished project; null until the tutor proposes one. */
  doneCard?: DoneCard | null
  /** Whether the programming suggestion was made on this lesson (once at most). */
  projectOffer?: ProjectOffer
  /** The question that asks it, while his answer is awaited; only that answer can accept it. */
  projectOfferCheck?: string | null
  /** A better voice the tutor suggests while the plan waits; null once he has answered. */
  styleTip?: StyleTip | null
  /** Compact lesson notes standing in for the messages up to notesSeq (design §4). */
  notes?: string | null
  notesSeq?: number | null
  /** How full Claude's context was after the last turn, and the window it has. */
  contextTokens?: number | null
  /** How full it was at the conversation's first call: its instructions and tools (compaction). */
  contextBase?: number | null
  contextWindow?: number | null
  /** When he archived the chat: out of the sidebar's dated groups, history kept. Null if not. */
  archivedAt?: string | null
  createdAt: string
  updatedAt: string
}

/** A one-page summary of a lesson, made when he asks (study tools design §6). */
export interface LessonSheet {
  markdown: string
  createdAt: string
}

/** divider: marks where a phase began; its markdown is the phase name. */
export type MessageRole = 'learner' | 'teacher' | 'note' | 'divider'

export interface Message {
  id: string
  sessionId: string
  /** 1, 2, 3… within one session: the order messages appeared. */
  seq: number
  role: MessageRole
  markdown: string
  createdAt: string
}

/** choice / math / explain are graded checks; question is an ungraded clarifying question. */
export type CheckKind = 'choice' | 'math' | 'explain' | 'question' | 'code' | 'trace'

export type CheckPurpose = 'predict' | 'check'

export type Verdict = 'correct' | 'incorrect' | 'judge'

export interface Answer {
  choiceIndex?: number
  latex?: string
  text?: string
  photoPaths?: string[]
  /** 0–100: his stated probability that the answer is right. Absent when he says "I don't know". */
  confidence?: number
  dontKnow?: boolean
  /** A trace table: his rows and the real trace the app recorded (study tools design §10). */
  trace?: TraceAnswer
  /** Socratic lessons: he asked Claude to just explain this one (study tools design §5). */
  justTell?: boolean
  /** He set the check aside by writing a free message instead. Never graded. */
  skipped?: boolean
  thinking?: string
  /** On teaching checks: what he thought while reading the explanation before it. */
  readingThinking?: string
  /** A code answer: what he wrote, in which language, and what its last run printed (null: not run). */
  code?: string
  language?: string
  run?: CodeRun | null
}

export interface Check {
  id: string
  sessionId: string
  /** The seq of the teacher message this check belongs to. */
  messageSeq: number
  kind: CheckKind
  /** predict: asked before the explanation, so a wrong answer never counts as a miss. Default check. */
  purpose?: CheckPurpose
  /** The plan node this check belongs to (absent while probing). */
  nodeId?: string
  prompt: string
  options?: string[]
  /** For a question: he may pick only one option (default: several). */
  single?: boolean
  correctIndex?: number
  expectedLatex?: string
  sigFigs?: number
  explanation?: string
  /** For code checks: the language, starter code and practice database. */
  code?: CodeSpec
  answer?: Answer
  verdict?: Verdict | null
  /**
   * The tutor overruled the app's automatic mark in its next turn (its own key was wrong, or his
   * answer was right in a form the check missed): the mark before, and the one sentence he reads.
   */
  regrade?: CheckRegrade
  createdAt: string
  answeredAt?: string
}

export interface CheckRegrade {
  from: Verdict
  reason: string
  at: string
}

export type TurnStatus = 'idle' | 'running' | 'error'

export interface TurnState {
  sessionId: string
  status: TurnStatus
  /** Plain-English error shown to him, with the fix. */
  error?: string
  /** What kind of failure it was (setup tells a sign-in or plan problem apart from the rest). */
  errorCode?: ErrorCode
  pendingCheckId: string | null
}

/** Claude Code sign-in state. The email is only for the sign-in page ("Signed in as…"); it never leaves the app. */
export interface ClaudeStatus {
  installed: boolean
  loggedIn: boolean
  /** e.g. "pro". */
  plan?: string
  email?: string
  /** Whole days until the login expires; null when unknown. */
  expiresInDays: number | null
  /** The installed Claude Code's version, from `claude --version` (e.g. "2.1.319"). */
  version?: string
}

/** A side question: a small thread about one passage of the lesson, answered by a helper. */
export interface SideThread {
  id: string
  sessionId: string
  /** The seq of the lesson block the passage came from. */
  anchorSeq: number
  /** The passage he selected. */
  quote: string
  createdAt: string
  exchanges: SideExchange[]
}

export type SideStatus = 'pending' | 'done' | 'error'

export interface SideExchange {
  id: string
  threadId: string
  seq: number
  question: string
  /** Markdown; streams in while pending. On error, a plain-English message. */
  answer: string
  status: SideStatus
  createdAt: string
}

/** An interactive visual shown in the lesson, built in the background by a helper call. */
export interface Demo {
  id: string
  sessionId: string
  /** The message it was asked for in. */
  messageSeq: number
  /** The plan step it was made for; absent when the teacher asked for it while teaching. */
  nodeId?: string
  /** The teacher message it is shown under; null while a planned one waits for its step. */
  shownSeq: number | null
  title: string
  /** What the teacher asked the page to let him see or try. */
  brief: string
  /**
   * The visual skill it was built with: a built-in id or one of his files (`file:<name>.md`);
   * absent on demos from before there were skills.
   */
  skill?: string
  /** Results the page must get right. */
  facts?: string[]
  status: 'pending' | 'done' | 'error'
  /** Plain-English reason, when status is error. */
  error?: string
  /** He has answered, moved or replayed something in it, so the tutor hears of it. */
  tried?: boolean
  createdAt: string
}

/** A file he attached to a lesson: the teacher searches it before the rest of his library. */
export interface LessonSource {
  fileId: number
  name: string
  path: string
  pages: number | null
  status: 'pending' | 'indexed' | 'error'
  /** Why it couldn't be read, when status is error. */
  error?: string
}

/** A page of his library the teacher read or looked at, shown as a card under its message. */
export interface PageRef {
  id: number
  sessionId: string
  messageSeq: number
  fileId: number
  /** File name, or null if the file has since left his library. */
  name: string | null
  page: number
  kind: 'read' | 'view'
}
