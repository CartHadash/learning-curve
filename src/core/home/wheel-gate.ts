/**
 * One step per scroll gesture (v0.3.0 design §1, "The switch"). A trackpad flick sends thirty or
 * more wheel events, and its momentum keeps sending them after the fingers lift, so a naive
 * "step on every event" would run through every mode. Instead the first event of a gesture steps,
 * and the gate stays shut until no event has arrived for `idleMs`: that ends the gesture and
 * absorbs the whole tail. Tiny deltas are trackpad noise and neither start nor extend a gesture.
 */

/** Smaller wheel movements than this (in pixels) are noise. */
export const WHEEL_NOISE = 4

export interface WheelGate {
  /** One wheel event: -1 (up), 1 (down) when it starts a gesture, 0 when it does not step. */
  feed(deltaY: number, now: number): -1 | 0 | 1
}

export function createWheelGate(idleMs = 150): WheelGate {
  // When the last real event of the current gesture arrived; null when no gesture is running.
  let last: number | null = null
  return {
    feed(deltaY, now) {
      if (!(Math.abs(deltaY) >= WHEEL_NOISE)) return 0
      const running = last !== null && now - last < idleMs
      last = now
      if (running) return 0
      return deltaY > 0 ? 1 : -1
    }
  }
}
