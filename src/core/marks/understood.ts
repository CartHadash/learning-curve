/**
 * Whether a lesson shows he understands its topic (spec §5.1.7): its last three answered checks
 * were all right, each with at least 70% confidence. Predictions (asked before the explanation),
 * checks he set aside and unanswered ones don't count; "I don't know" is never confident.
 */
import type { Check } from '../types'

export const UNDERSTOOD_CHECKS = 3
export const UNDERSTOOD_CONFIDENCE = 70

export function understood(checks: Check[]): boolean {
  const answered = checks.filter((c) => c.answer && !c.answer.skipped && c.purpose !== 'predict')
  const last = answered.slice(-UNDERSTOOD_CHECKS)
  return (
    last.length === UNDERSTOOD_CHECKS &&
    last.every(
      (c) =>
        c.verdict === 'correct' &&
        !c.answer!.dontKnow &&
        (c.answer!.confidence ?? 0) >= UNDERSTOOD_CONFIDENCE
    )
  )
}
