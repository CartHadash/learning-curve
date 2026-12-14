/** What his past papers look like, so new questions can be written in the same style. */
import type { PastQuestion } from './types'

export interface StyleProfile {
  questions: number
  marks: { min: number; max: number; mean: number }
  partsPerQuestion: number
  commandTerms: Array<{ term: string; count: number }>
}

export function styleProfile(
  questions: Array<Pick<PastQuestion, 'commandTerms' | 'marks' | 'parts'>>
): StyleProfile {
  const n = questions.length
  const marks = questions.map((q) => q.marks)
  const counts = new Map<string, number>()
  for (const q of questions) for (const t of q.commandTerms) counts.set(t, (counts.get(t) ?? 0) + 1)
  const round = (x: number): number => Math.round(x * 10) / 10
  return {
    questions: n,
    marks: n
      ? {
          min: Math.min(...marks),
          max: Math.max(...marks),
          mean: round(marks.reduce((a, b) => a + b, 0) / n)
        }
      : { min: 0, max: 0, mean: 0 },
    partsPerQuestion: n ? round(questions.reduce((a, q) => a + q.parts.length, 0) / n) : 0,
    commandTerms: [...counts]
      .map(([term, count]) => ({ term, count }))
      .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
      .slice(0, 12)
  }
}

/** The profile in a few lines for the paper writer. */
export function styleText(p: StyleProfile): string {
  if (!p.questions) return 'No past papers imported for this subject yet: follow IB conventions.'
  return [
    `From ${p.questions} past questions: ${p.marks.min}–${p.marks.max} marks each (mean ${p.marks.mean}), about ${p.partsPerQuestion} parts per question.`,
    `Command terms used most: ${p.commandTerms.map((c) => `${c.term} (${c.count})`).join(', ')}.`
  ].join('\n')
}
