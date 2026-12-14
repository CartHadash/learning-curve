/**
 * When a long lesson is compacted (study tools design §4). Early, to save his usage: past 60,000
 * tokens at the end of a step, so the notes cut at a natural seam; and in any case before Claude's
 * memory is 85% full.
 */
export const COMPACT_AT = 60_000
const FORCE_SHARE = 0.85

export function shouldCompact(
  s: { contextTokens?: number | null; contextWindow?: number | null },
  endedAtStep: boolean
): boolean {
  const tokens = s.contextTokens ?? 0
  if (!tokens) return false
  if (s.contextWindow && tokens > s.contextWindow * FORCE_SHARE) return true
  return endedAtStep && tokens > COMPACT_AT
}
