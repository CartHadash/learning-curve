/**
 * Read first, mark second: his photographed answers are written out, he checks the write-out
 * beside each photo, and only then are they marked. Also the marks he types himself for a printed
 * paper. Plain functions; the reading turn and the store live in main.
 */
import { answerKey } from './attempt'
import type { PaperAttempt, PaperQuestion, PartMark, PartReading } from './types'

/** A correction he made to a reading, kept on his Mac and shown to the reader next time. */
export interface ReadingCorrection {
  readAs: string
  corrected: string
}

/** How long a kept correction may be on each side, so the examples stay short. */
export const CORRECTION_MAX = 300
/** How many of his past corrections the reader is shown. */
export const CORRECTION_EXAMPLES = 8

/** Whether every part of a question has a mark he typed. */
export function selfMarked(q: PaperQuestion, selfMarks: Record<string, number>): boolean {
  return q.parts.every((p) => typeof selfMarks[answerKey(q.id, p.label)] === 'number')
}

/** The questions whose photos must be read before marking: photos, and not marked by him. */
export function questionsToRead(a: PaperAttempt, questions: PaperQuestion[]): PaperQuestion[] {
  const own = a.selfMarks ?? {}
  return questions.filter((q) => (a.photos[q.id]?.length ?? 0) > 0 && !selfMarked(q, own))
}

/** The marks he typed, as draft marks (no comment: he marked them with the printed scheme). */
export function selfMarkDraft(
  questions: PaperQuestion[],
  selfMarks: Record<string, number>
): PartMark[] {
  return questions.flatMap((q) =>
    q.parts
      .filter((p) => typeof selfMarks[answerKey(q.id, p.label)] === 'number')
      .map((p) => ({
        questionId: q.id,
        label: p.label,
        awarded: Math.min(p.marks, Math.max(0, Math.round(selfMarks[answerKey(q.id, p.label)]))),
        codes: [],
        comment: '',
        lost: null,
        topicId: null,
        pattern: null
      }))
  )
}

/** Typed marks kept only where they name a part of the paper and fit its marks. */
export function cleanSelfMarks(v: unknown, questions: PaperQuestion[]): Record<string, number> {
  if (typeof v !== 'object' || v === null) return {}
  const max = new Map(
    questions.flatMap((q) => q.parts.map((p) => [answerKey(q.id, p.label), p.marks]))
  )
  const out: Record<string, number> = {}
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const m = max.get(k)
    if (m === undefined || typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > m) continue
    out[k] = n
  }
  return out
}

/** The parts of the questions to read that have no reading yet. */
export function unreadParts(questions: PaperQuestion[], read: PartReading[]): string[] {
  const done = new Set(read.map((r) => answerKey(r.questionId, r.label)))
  return questions.flatMap((q) =>
    q.parts
      .filter((p) => !done.has(answerKey(q.id, p.label)))
      .map((p) => `Q${q.position}${q.parts.length > 1 ? p.label : ''}`)
  )
}

/** One reading call checked against the questions being read. */
export function validateReading(
  args: { questionId: string; label: string; text: string; unsure?: string[] },
  questions: PaperQuestion[]
): { ok: true; value: PartReading } | { ok: false; error: string } {
  const q = questions.find((x) => x.id === args.questionId)
  if (!q) return { ok: false, error: 'That question is not one of the photographed questions.' }
  if (!q.parts.some((p) => p.label === args.label))
    return {
      ok: false,
      error: `Question ${q.position} has parts ${q.parts.map((p) => p.label).join(', ')}.`
    }
  const text = args.text.trim()
  // An unsure bit must be words from the write-out, so he can find it there.
  const unsure = (args.unsure ?? [])
    .map((u) => u.trim())
    .filter((u) => u && text.includes(u))
    .slice(0, 8)
  return { ok: true, value: { questionId: q.id, label: args.label, text, unsure } }
}

/** What he changed in the reading: one correction per part he rewrote. */
export function readingCorrections(
  read: PartReading[],
  approved: Array<{ questionId: string; label: string; text: string }>
): ReadingCorrection[] {
  const before = new Map(read.map((r) => [answerKey(r.questionId, r.label), r.text.trim()]))
  const out: ReadingCorrection[] = []
  for (const a of approved) {
    const was = before.get(answerKey(a.questionId, a.label))
    const now = a.text.trim()
    if (was === undefined || was === now) continue
    out.push({ readAs: was.slice(0, CORRECTION_MAX), corrected: now.slice(0, CORRECTION_MAX) })
  }
  return out
}

/** His past corrections as examples for the reader. */
export function correctionExamples(cs: ReadingCorrection[]): string {
  if (!cs.length) return ''
  return [
    'Earlier readings of his handwriting that he corrected (read as → what he wrote):',
    ...cs.slice(0, CORRECTION_EXAMPLES).map((c) => `- "${c.readAs}" → "${c.corrected}"`)
  ].join('\n')
}
