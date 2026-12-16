import type { MistakePattern } from '../marks/mistakes'
/**
 * Exam papers: his past papers split into a question bank, papers Learning Curve writes in their
 * style, and his attempts at them with their marks (a draft first, then what he confirms).
 */
import type { Answer } from '../types'

/** IB mark codes: method, accuracy, reasoning, independent; AG ("answer given") earns nothing. */
export type MarkCode = 'M' | 'A' | 'R' | 'B' | 'AG'

export interface SchemePoint {
  code: MarkCode
  marks: number
  text: string
}

export interface QuestionPart {
  /** "a", "b(i)"… */
  label: string
  prompt: string
  marks: number
  kind: 'math' | 'explain'
  scheme: SchemePoint[]
  expectedLatex?: string
}

export interface PastPaper {
  id: number
  fileId: number
  subject: string
  /** "Paper 1" */
  paper: string
  /** "May 2023 TZ1" */
  session: string
  markschemeFileId: number | null
  /** A past paper as printed, or a question bank (pack) whose questions come from many papers.
   * A file he marked as a markscheme or as other keeps its row and history, hidden from lists. */
  kind: 'paper' | 'bank' | 'scheme' | 'other'
  status: 'pending' | 'done' | 'failed'
  error: string | null
  createdAt: string
}

export interface PastQuestion {
  id: number
  pastPaperId: number
  /** "7" or "12" as printed. */
  number: string
  pages: [number, number]
  topic: string
  commandTerms: string[]
  marks: number
  text: string
  parts: QuestionPart[]
  /** Where the scheme came from: his markscheme file, Claude, or none yet. */
  schemeSource: 'file' | 'claude' | null
  /** The split looked doubtful (marks don't add up, text cut across pages). */
  needsCheck: boolean
  doneAt: string | null
  score: number | null
  /** The pack's own key for the question ("N7"), when it has one. */
  sourceKey: string | null
  /** The session the question first appeared in ("Nov 2018"), for bank questions. */
  session: string | null
  level: 'SL' | 'HL' | null
  /** Pages of the paired markscheme that answer it. */
  schemePages: [number, number] | null
  /** How many generated papers have used it, and when last. */
  useCount: number
  lastUsedAt: string | null
  /** The parts retyped from the page once a paper first used it (null until then). */
  retype: QuestionPart[] | null
  /** How he wants it shown on a paper; null leaves it to the automatic choice. */
  showAs: 'text' | 'picture' | null
  /** It has a diagram, graph or table, so a picture shows it best. */
  hasFigure: boolean
  /** Where its picture is cut from its pages (null until made). */
  crop: QuestionCrop[] | null
}

/** How a real question from his files shows on a paper: its retyped text, or its page cut out. */
export interface PastQuestionView {
  pastQuestionId: number
  fileId: number
  /** Shown as a picture of its page (his choice, or the automatic one). */
  picture: boolean
  /** His own choice; null when the automatic one stands. */
  chosen: 'text' | 'picture' | null
  crop: QuestionCrop[]
}

/** One page's slice of a question's picture, from the page top (0) to the bottom (1). */
export interface QuestionCrop {
  page: number
  top: number
  bottom: number
}

/** A question as the importer finds it; the store adds its ids and his record. The bank fields
 * are optional, so the paper importer can leave them out (they are stored as null). */
export type NewPastQuestion = Omit<
  PastQuestion,
  | 'id'
  | 'pastPaperId'
  | 'doneAt'
  | 'score'
  | 'useCount'
  | 'lastUsedAt'
  | 'retype'
  | 'showAs'
  | 'hasFigure'
  | 'crop'
  | 'sourceKey'
  | 'session'
  | 'level'
  | 'schemePages'
> &
  Partial<Pick<PastQuestion, 'sourceKey' | 'session' | 'level' | 'schemePages'>>

export interface Paper {
  id: string
  title: string
  description: string
  subject: string
  paper: string
  topics: string[]
  minutes: number
  calculator: boolean
  /** How many past questions to mix in. */
  mix: 'new' | 'mixed' | 'past'
  /** What the paper covers: the whole exam, his weak spots, or one topic (absent: full). */
  scope?: PaperScope
  model: string
  effort: string
  status: 'writing' | 'ready' | 'failed'
  error: string | null
  createdAt: string
}

export interface PaperQuestion {
  id: string
  paperId: string
  position: number
  topic: string
  parts: QuestionPart[]
  /** Set when this is one of his past questions. */
  pastQuestionId: number | null
  /** "May 2023 TZ1 Paper 1, question 7" for a past question. */
  source: string | null
}

export interface PartMark {
  questionId: string
  label: string
  awarded: number
  codes: string[]
  comment: string
  /** Where marks were lost, if any. */
  lost: string | null
  /** The syllabus topic this part tests (absent in drafts from before topics existed). */
  topicId?: string | null
  /** Why marks were lost here, when they were. */
  pattern?: MistakePattern | null
}

/** What a generated paper covers. */
export type PaperScope = 'full' | 'weak' | 'topic'

/**
 * One part of his handwritten answer as read from its photo, before any marking. He checks it
 * beside the photo; `unsure` names the bits the reader could not make out for certain.
 */
export interface PartReading {
  questionId: string
  label: string
  text: string
  unsure: string[]
}

export interface PaperAttempt {
  id: string
  paperId: string
  mode: 'app' | 'print'
  startedAt: string
  secondsUsed: number
  /** Keyed by "<questionId>:<label>". */
  answers: Record<string, Answer>
  /** Photos of working, keyed by question id. */
  photos: Record<string, string[]>
  draft: PartMark[] | null
  confirmed: PartMark[] | null
  /** Marks he typed himself for a printed paper, keyed by "<questionId>:<label>". */
  selfMarks?: Record<string, number>
  /** His photographed answers as read, waiting for (or past) his check. */
  reading?: PartReading[] | null
  /** reading: his photos are being read; read: the reading waits for his check. */
  status:
    'sitting' | 'reading' | 'read' | 'submitted' | 'marking' | 'draft' | 'confirmed' | 'failed'
  error: string | null
}
