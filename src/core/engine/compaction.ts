/**
 * When a long lesson is compacted (study tools design §4). Early, to save his usage: once the
 * conversation itself has passed 30,000 tokens, at the end of a plan step, so the notes cut at a
 * natural seam; and in any case before Claude's memory is 85% full.
 *
 * Only the conversation counts (token fix round 2, 2026-12-15): what its first call held, the
 * instructions and tools (contextBase), is the same in every call and no shorter after the notes.
 * The 30,000 was lowered from 60,000 in round 1: every call re-reads the whole conversation, so a
 * shorter one costs less on each call.
 */
import type { Message } from '../types'

export const COMPACT_AT = 30_000
const FORCE_SHARE = 0.85
/** The last messages of the lesson that the fresh conversation keeps word for word. */
export const KEEP_VERBATIM = 4

export function shouldCompact(
  s: { contextTokens?: number | null; contextBase?: number | null; contextWindow?: number | null },
  endedAtStep: boolean
): boolean {
  const tokens = s.contextTokens ?? 0
  if (!tokens) return false
  if (s.contextWindow && tokens > s.contextWindow * FORCE_SHARE) return true
  return endedAtStep && tokens - (s.contextBase ?? 0) > COMPACT_AT
}

/**
 * The last message the notes stand in for: everything after it (the last KEEP_VERBATIM messages
 * between him and the tutor, and any notes or dividers among them) is replayed exactly.
 */
export function notesUpTo(messages: Pick<Message, 'seq' | 'role'>[]): number {
  const said = messages
    .filter((m) => m.role === 'learner' || m.role === 'teacher')
    .map((m) => m.seq)
    .sort((a, b) => a - b)
  const firstKept = said.at(-KEEP_VERBATIM)
  return firstKept === undefined ? 0 : firstKept - 1
}
