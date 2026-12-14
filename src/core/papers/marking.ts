/** The rules and sums for marking a paper: one mark per part, never more than the part carries. */
import type { AwardArgs } from '../engine/tool-schemas'
import type { PaperQuestion, PartMark } from './types'

const name = (q: PaperQuestion, label: string): string =>
  q.parts.length > 1 ? `${q.position}(${label})` : String(q.position)

export function validateAward(
  a: AwardArgs,
  questions: PaperQuestion[],
  /** His topic ids for this subject; when given, topicId must be one of them. */
  topicIds?: Set<string>,
  /** Parts already asked once for a pattern: a second time the mark is kept, pattern unnamed. */
  askedForPattern?: Set<string>
): { ok: true } | { ok: false; error: string } {
  const q = questions.find((x) => x.id === a.questionId)
  const p = q?.parts.find((x) => x.label === a.label)
  if (!q || !p)
    return { ok: false, error: 'That part is not on this paper; use the ids and labels given.' }
  if (a.awarded > p.marks)
    return {
      ok: false,
      error: `Part ${name(q, p.label)} is worth ${p.marks}; you awarded ${a.awarded}.`
    }
  if (a.awarded < p.marks && !a.pattern && !askedForPattern?.has(`${q.id}:${p.label}`))
    return {
      ok: false,
      error: `Name the mistake pattern behind the lost marks in part ${name(q, p.label)}.`
    }
  if (a.topicId && topicIds && !topicIds.has(a.topicId))
    return { ok: false, error: `Unknown topic id: ${a.topicId}. Use an id from the topic list.` }
  return { ok: true }
}

/** Parts with no mark yet, as printed ("1(b)", "2"). */
export function unmarkedParts(questions: PaperQuestion[], marks: PartMark[]): string[] {
  return questions.flatMap((q) =>
    q.parts
      .filter((p) => !marks.some((m) => m.questionId === q.id && m.label === p.label))
      .map((p) => name(q, p.label))
  )
}

export function markingTotals(
  questions: PaperQuestion[],
  marks: PartMark[]
): { awarded: number; marks: number } {
  return {
    awarded: marks.reduce((n, m) => n + m.awarded, 0),
    marks: questions.reduce((n, q) => n + q.parts.reduce((m, p) => m + p.marks, 0), 0)
  }
}

/** Topics where any part fell short, in paper order. */
export function lostTopics(questions: PaperQuestion[], marks: PartMark[]): string[] {
  const out: string[] = []
  for (const q of questions)
    for (const p of q.parts) {
      const m = marks.find((x) => x.questionId === q.id && x.label === p.label)
      if ((m?.awarded ?? 0) < p.marks && !out.includes(q.topic)) out.push(q.topic)
    }
  return out
}

/** His marks per topic on this paper, in the order the topics first appear. */
export function topicTotals(
  questions: PaperQuestion[],
  marks: PartMark[]
): Array<{ topic: string; awarded: number; marks: number }> {
  const out: Array<{ topic: string; awarded: number; marks: number }> = []
  for (const q of questions) {
    let row = out.find((r) => r.topic === q.topic)
    if (!row) out.push((row = { topic: q.topic, awarded: 0, marks: 0 }))
    for (const p of q.parts) {
      row.marks += p.marks
      row.awarded += marks.find((m) => m.questionId === q.id && m.label === p.label)?.awarded ?? 0
    }
  }
  return out
}
