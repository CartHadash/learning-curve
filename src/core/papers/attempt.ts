/** Sitting a paper: what is still unanswered, and how long is left. */
import type { Answer } from '../types'
import type { PaperAttempt, PaperQuestion } from './types'

export const answerKey = (questionId: string, label: string): string => `${questionId}:${label}`

const answered = (a: Answer | undefined): boolean =>
  !!a && (!!a.text?.trim() || !!a.latex?.trim() || a.choiceIndex !== undefined)

/** Parts with no answer, as printed ("1(b)", or "2" for a one-part question). A photo of
 * working answers its whole question. */
export function unansweredParts(
  questions: PaperQuestion[],
  answers: Record<string, Answer>,
  photos: Record<string, string[]>
): string[] {
  const out: string[] = []
  for (const q of questions) {
    if (photos[q.id]?.length) continue
    for (const p of q.parts)
      if (!answered(answers[answerKey(q.id, p.label)]))
        out.push(q.parts.length > 1 ? `${q.position}(${p.label})` : String(q.position))
  }
  return out
}

/** Seconds left on the clock, counted from when he started (it runs even if he leaves). */
export function secondsLeft(startedAt: string, minutes: number, now: Date): number {
  const used = Math.floor((now.getTime() - Date.parse(startedAt)) / 1000)
  return Math.max(0, minutes * 60 - used)
}

/**
 * Whether the screen may be sent the markschemes: only once a marking of the paper has been
 * confirmed, and never while he is sitting it (a second sitting gets what a first one would).
 */
export function schemesVisible(
  markedBefore: boolean,
  attemptStatus: PaperAttempt['status'] | null
): boolean {
  return markedBefore && attemptStatus !== 'sitting'
}
