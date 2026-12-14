/**
 * Turns an export of his AA HL Tracker (the artifact's database: papers, topics, assessments…)
 * into rows for the app. Pure: anything it can't use is listed in `skipped` with the reason,
 * never thrown, so one odd document never blocks the rest.
 */
import type { Assessment, Result, TopicMark, TopicNote } from './types'

export type TrackerPaper = Omit<Result, 'id' | 'subjectId' | 'source'> & { topics: TopicMark[] }
export type TrackerNote = TopicNote
export type TrackerAssessment = Omit<Assessment, 'id' | 'subjectId'>

export interface TrackerImport {
  papers: TrackerPaper[]
  notes: TrackerNote[]
  assessments: TrackerAssessment[]
  skipped: string[]
}

type Doc = Record<string, unknown>
const isDoc = (v: unknown): v is Doc => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const docs = (v: unknown): Array<[string, Doc]> =>
  isDoc(v) ? Object.entries(v).filter((e): e is [string, Doc] => isDoc(e[1])) : []
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

function gotMax(v: unknown): { got: number; max: number } | null {
  if (!isDoc(v)) return null
  const got = num(v.got)
  const max = num(v.max)
  return got !== null && max !== null && max > 0 ? { got, max } : null
}

export function parseTrackerExport(json: unknown, knownTopics: Set<string>): TrackerImport {
  if (!isDoc(json) || !(isDoc(json.papers) || isDoc(json.topics) || isDoc(json.assessments)))
    throw new Error(
      "That file isn't an AA HL Tracker export: it has no papers, topics or assessments."
    )
  const out: TrackerImport = { papers: [], notes: [], assessments: [], skipped: [] }

  for (const [id, d] of docs(json.papers)) {
    const got = num(d.got)
    const max = num(d.max)
    const date = str(d.date)
    if (got === null || max === null || max <= 0 || !date) {
      out.skipped.push(`Paper ${id}: it has no marks or no date.`)
      continue
    }
    const topics: TopicMark[] = []
    for (const [topicId, v] of Object.entries(isDoc(d.tp) ? d.tp : {})) {
      const pair = Array.isArray(v) ? v : []
      const tg = num(pair[0])
      const tm = num(pair[1])
      if (!knownTopics.has(topicId))
        out.skipped.push(`Paper ${id}: marks on unknown topic ${topicId}.`)
      else if (tg === null || tm === null || tm <= 0)
        out.skipped.push(`Paper ${id}: unreadable marks on ${topicId}.`)
      else topics.push({ topicId, got: tg, max: tm })
    }
    out.papers.push({
      sourceId: id,
      name: str(d.name) ?? id,
      date,
      got,
      max,
      tAllowed: num(d.tAllowed),
      tUsed: num(d.tUsed),
      calc: str(d.calc),
      timed: typeof d.timed === 'boolean' ? d.timed : null,
      well: str(d.well),
      improve: str(d.improve),
      topics
    })
  }

  for (const [topicId, d] of docs(json.topics)) {
    if (!knownTopics.has(topicId)) {
      out.skipped.push(`A note on unknown topic ${topicId}.`)
      continue
    }
    const sug = isDoc(d.sug) ? str(d.sug.why) : null
    out.notes.push({
      topicId,
      note: str(d.note),
      may: d.may === 'strong' || d.may === 'weak' ? d.may : null,
      severity: num(d.sev),
      suggestion: sug
    })
  }

  for (const [id, d] of docs(json.assessments)) {
    const papers: TrackerAssessment['papers'] = {}
    for (const k of ['p1', 'p2', 'p3'] as const) {
      const p = gotMax(d[k])
      if (p) papers[k] = p
    }
    const date = str(d.date)
    if (!date) {
      out.skipped.push(`Assessment ${id}: it has no date.`)
      continue
    }
    out.assessments.push({
      sourceId: id,
      name: str(d.name) ?? id,
      date,
      kind: str(d.kind) ?? 'done',
      papers,
      reported: str(d.reported) ?? (num(d.reported) !== null ? String(d.reported) : null),
      target: num(d.target),
      note: str(d.note)
    })
  }

  const questions = docs(json.questions).length
  if (questions)
    out.skipped.push(
      `${plural(questions, 'logged question')}: the app doesn't keep single questions yet.`
    )
  const exams = docs(json.exams).length
  if (exams) out.skipped.push(`${plural(exams, 'logged exam')}: the app doesn't keep these yet.`)
  return out
}
