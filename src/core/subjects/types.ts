/** A subject as stored: one of his IB subjects, or a learning track he created when tagging. */
export interface Subject {
  id: string
  name: string
  short: string
  level: 'HL' | 'SL' | 'core' | 'track'
  colour: string
  pdfName: string | null
  /** 'none': a subject without a grading scale; it shows no grade. */
  grading: 'numeric' | 'letter' | 'none'
  position: number
  draft: boolean
  track: boolean
}

export interface Topic {
  id: string
  subjectId: string
  area: string
  areaName: string
  code: string
  name: string
  position: number
  draft: boolean
  /** He renamed or added it, so a newer built-in catalogue never touches it. */
  edited: boolean
}

export type SubjectWithTopics = Subject & { topics: Topic[] }

/** A topic tag on a lesson or practice session. A learning track has no topic (topicId null). */
export interface SessionTag {
  sessionId: string
  subjectId: string
  topicId: string | null
  /** He accepted it (by accepting the plan, or by choosing it); only confirmed tags count. */
  confirmed: boolean
  by: 'claude' | 'him'
}
