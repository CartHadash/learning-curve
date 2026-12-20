/**
 * One step per scroll gesture (v0.3.0 design §1, "The switch"). A trackpad flick sends thirty or
 * more wheel events, and its momentum keeps sending them, fading, after the fingers lift, so a
 * naive "step on every event" would run through every choice. Instead the first event of a
 * gesture steps, and the rest of that gesture (its tail included) does not.
 *
 * A new gesture starts when either
 *  - no real event has come for `idleMs` (the tail ended, or a mouse wheel was turned notch by
 *    notch), or
 *  - the deltas rise again: the gesture had begun to fade (down to 70% of its peak) and an event
 *    is now at least 1.5 times the lowest value since, and big enough to be a push (12 px). That
 *    is a second swipe started while the first one's momentum was still running, so he does not
 *    have to wait for the tail to die out.
 * Whatever starts it, steps are never closer than `MIN_STEP_MS`. Tiny deltas are trackpad noise
 * and neither start nor extend a gesture.
 */

/** Smaller wheel movements than this (in pixels) are noise. */
export const WHEEL_NOISE = 4
/** The shortest time between two steps. */
export const MIN_STEP_MS = 120
/** A gesture has begun to fade when an event is at or under this share of its peak. */
const FADED = 0.7
/** A rise of this factor over the lowest value of the fade starts a new gesture... */
const RISE = 1.5
/** ...if the event is at least this big (pixels). */
const RISE_FLOOR = 12

export interface WheelGate {
  /** One wheel event: -1 (up), 1 (down) when it starts a gesture, 0 when it does not step. */
  feed(deltaY: number, now: number): -1 | 0 | 1
}

export function createWheelGate(idleMs = 80): WheelGate {
  // The last real event; null before the first.
  let last: number | null = null
  let lastStep = -Infinity
  // The current gesture: its biggest delta, the lowest since it began to fade (null before that).
  let peak = 0
  let low: number | null = null
  return {
    feed(deltaY, now) {
      const size = Math.abs(deltaY)
      if (!(size >= WHEEL_NOISE)) return 0
      const idle = last === null || now - last >= idleMs
      last = now
      let fresh = idle
      if (!idle) {
        if (low !== null && size >= RISE * low && size >= RISE_FLOOR) fresh = true
        else if (size <= peak * FADED) low = Math.min(low ?? size, size)
        else if (low !== null) low = Math.min(low, size)
      }
      if (!fresh) {
        peak = Math.max(peak, size)
        return 0
      }
      peak = size
      low = null
      if (now - lastStep < MIN_STEP_MS) return 0
      lastStep = now
      return deltaY > 0 ? 1 : -1
    }
  }
}
