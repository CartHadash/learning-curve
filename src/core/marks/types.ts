/** One component's grade boundaries for a subject ("overall" is out of 100, as percentages). */
export interface Boundary {
  subjectId: string
  component: string
  max: number
  /** The lowest mark for each grade, lowest grade first (1→7, or E→A for TOK and EE). */
  lower: number[]
  /** "May 2026" (from the PDF) or "edited" (his change, never overwritten by an import). */
  source: string
  timezone: number
}

/** A confirmed paper result (imported from his tracker, or later marked in the app). */
export interface Result {
  id: number
  subjectId: string
  /** "tracker" for imported ones; Part 2 adds "school" and "generator". */
  source: string
  sourceId: string
  name: string
  date: string
  got: number
  max: number
  tAllowed: number | null
  tUsed: number | null
  calc: string | null
  timed: boolean | null
  well: string | null
  improve: string | null
}

export interface TopicMark {
  topicId: string
  got: number
  max: number
}

export type ResultWithTopics = Result & { topics: TopicMark[] }

/** His note on a topic, from the tracker (what he flagged after the May exams, and why). */
export interface TopicNote {
  topicId: string
  note: string | null
  may: 'strong' | 'weak' | null
  severity: number | null
  suggestion: string | null
}

/** A multi-paper assessment such as a mock, with marks per paper. */
export interface Assessment {
  id: number
  sourceId: string
  subjectId: string
  name: string
  date: string
  kind: string
  papers: Partial<Record<'p1' | 'p2' | 'p3', { got: number; max: number }>>
  reported: string | null
  target: number | null
  note: string | null
}

/** A topic on a subject's page: its score, level and trend from his papers, how often he said he
 * struggled with it on teacher-marked papers, and whether it's an exam-execution gap. */
export interface TopicRow {
  topicId: string
  percent: number | null
  grade: number | null
  trend: 'up' | 'down' | 'flat' | null
  attempts: number
  struggled: number
  gap: boolean
}

/** A mistake pattern that keeps coming back (twice or more in the last 60 days). */
export interface RecurringMistake {
  pattern: string
  count: number
  lost: number
  topics: string[]
}
