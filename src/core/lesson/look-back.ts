/**
 * The quick look back (sittings, 2026-12-15): a lesson he comes back to after more than a day
 * opens with a line or two on where it stands, sometimes one question. The same day it goes
 * straight in. The tutor is told in the turn header; teach.md says how.
 */

/** Away for longer than this, and the next turn opens with a look back. */
export const LOOK_BACK_AFTER_MS = 24 * 60 * 60 * 1000

/** The header line for a lesson he returns to after `lastAt` (the tutor's last word), or null. */
export function lookBackLine(lastAt: string | null | undefined, now: number): string | null {
  if (!lastAt) return null
  const away = now - Date.parse(lastAt)
  if (!Number.isFinite(away) || away <= LOOK_BACK_AFTER_MS) return null
  const days = Math.floor(away / LOOK_BACK_AFTER_MS)
  return `Back after ${days === 1 ? 'a day' : `${days} days`} away: open with a quick look back before going on.`
}
