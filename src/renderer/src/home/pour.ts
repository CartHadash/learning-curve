/**
 * Finishing a lesson pours it into today's pile (new look design 2026-12-10, batch 5). The lesson
 * leaves a note here when it finishes while open; the week's piles take the note the next time
 * they are drawn, and today's pile grows from low to its height once. Kept in memory only: a note
 * not taken before the app closes is simply gone.
 */
let waiting = false

/** A lesson just finished. */
export function notePour(): void {
  waiting = true
}

/** Whether a lesson finished since the piles were last drawn; asking clears it. */
export function takePour(): boolean {
  const was = waiting
  waiting = false
  return was
}
