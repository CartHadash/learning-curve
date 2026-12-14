/**
 * The lesson's learning curve (new look design 2026-12-10, batch 5): the line the step bar's sand
 * lies under. It climbs fast at first and then flattens, the way learning does. Plain numbers
 * with no DOM, so it is tested on its own.
 */

/** How tall the curve is at its start and at its end, as shares of the bar. The first step is a
 * slot he can see even when the lesson has many (2026-12-11: it began at 0.12, too low). */
const LOW = 0.3
const HIGH = 0.92

/** How far down the bar (0 at its top, 1 at its bottom) the curve runs at `u` (0–1) across it. */
export function curveTop(u: number): number {
  const at = Math.min(1, Math.max(0, u))
  return 1 - (LOW + (HIGH - LOW) * (1 - Math.pow(1 - at, 2.3)))
}

/** The step he is on starts this full, and each right answer in it adds a share, up to a cap:
 * the last of it comes when the step is done. */
export const CURRENT = { base: 0.4, perRight: 0.16, most: 0.88 } as const

/** How full of sand the step he is on is, after `rights` right answers in it. */
export function currentFill(rights = 0): number {
  return Math.min(CURRENT.most, CURRENT.base + CURRENT.perRight * Math.max(0, rights))
}
