/**
 * How well a topic is known, for the Subjects page (run 6, 2026-12-13). Paper marks weigh most;
 * answers in lessons and practice tagged with the topic weigh less. With too little to go on, a
 * topic is only "studied".
 */
export type ProficiencyLevel = 'secure' | 'getting' | 'shaky' | 'studied'

/** What is known about one topic: marks from papers, and answers in tagged lessons and practice. */
export interface TopicEvidence {
  topicId: string
  paperGot: number
  paperMax: number
  answers: number
  right: number
}

export interface TopicProficiency {
  topicId: string
  level: ProficiencyLevel
  /** 0 to 1, or null while there is too little to go on. */
  score: number | null
}

export const PAPER_WEIGHT = 3
export const ANSWER_WEIGHT = 1
/** Fewer marks or answers than this say too little on their own. */
export const MIN_PAPER_MARKS = 4
export const MIN_ANSWERS = 5
export const SECURE_FROM = 0.75
export const GETTING_FROM = 0.5

export function proficiency(e: TopicEvidence): TopicProficiency {
  const papers = e.paperMax >= MIN_PAPER_MARKS
  const answers = e.answers >= MIN_ANSWERS
  if (!papers && !answers) return { topicId: e.topicId, level: 'studied', score: null }
  // Once one kind is enough, the little there is of the other kind still counts.
  const parts: Array<[share: number, weight: number]> = []
  if (e.paperMax > 0) parts.push([e.paperGot / e.paperMax, PAPER_WEIGHT])
  if (e.answers > 0) parts.push([e.right / e.answers, ANSWER_WEIGHT])
  const weight = parts.reduce((n, [, w]) => n + w, 0)
  const score = Math.min(1, Math.max(0, parts.reduce((n, [s, w]) => n + s * w, 0) / weight))
  const level = score >= SECURE_FROM ? 'secure' : score >= GETTING_FROM ? 'getting' : 'shaky'
  return { topicId: e.topicId, level, score }
}
