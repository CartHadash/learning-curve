import { nudgeOut, type FreeArea } from './notes-layout'

/** A floating note: top-left corner, size (px) and velocity (px/s). No rotation. */
export interface Body {
  x: number
  y: number
  w: number
  h: number
  vx: number
  vy: number
}

export const DRIFT = { min: 3, max: 7 }
export const RESTITUTION = 0.8

/** A random direction at a speed within the drift limits. */
export function newVelocity(rand: () => number): { vx: number; vy: number } {
  const angle = rand() * Math.PI * 2
  const speed = DRIFT.min + rand() * (DRIFT.max - DRIFT.min)
  return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed }
}

function overlap(a: Body, b: Body): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

/** One body's move: drift, then bounce off the pane edges and the column. */
function move(prev: Body, area: FreeArea, dt: number): Body {
  const { bounds, block } = area
  const b = { ...prev, x: prev.x + prev.vx * dt, y: prev.y + prev.vy * dt }
  if (b.x < bounds.x0) {
    b.x = bounds.x0
    b.vx = Math.abs(b.vx) * RESTITUTION
  } else if (b.x + b.w > bounds.x1) {
    b.x = bounds.x1 - b.w
    b.vx = -Math.abs(b.vx) * RESTITUTION
  }
  if (b.y < bounds.y0) {
    b.y = bounds.y0
    b.vy = Math.abs(b.vy) * RESTITUTION
  } else if (b.y + b.h > bounds.y1) {
    b.y = bounds.y1 - b.h
    b.vy = -Math.abs(b.vy) * RESTITUTION
  }
  const inBlock = b.x < block.x1 && b.x + b.w > block.x0 && b.y < block.y1 && b.y + b.h > block.y0
  if (inBlock) {
    // The side it was outside of before this step is the side it bounces back to.
    if (prev.x + prev.w <= block.x0) {
      b.x = block.x0 - b.w
      b.vx = -Math.abs(b.vx) * RESTITUTION
    } else if (prev.x >= block.x1) {
      b.x = block.x1
      b.vx = Math.abs(b.vx) * RESTITUTION
    } else if (prev.y + prev.h <= block.y0) {
      b.y = block.y0 - b.h
      b.vy = -Math.abs(b.vy) * RESTITUTION
    } else if (prev.y >= block.y1) {
      b.y = block.y1
      b.vy = Math.abs(b.vy) * RESTITUTION
    } else {
      Object.assign(b, nudgeOut(b, area))
    }
  }
  return b
}

/** Pulls speeds above the drift ceiling back down and lifts those below the floor. */
function settleSpeed(b: Body, dt: number): void {
  const speed = Math.hypot(b.vx, b.vy)
  let target = speed
  if (speed > DRIFT.max) target = DRIFT.max + (speed - DRIFT.max) * Math.exp(-dt * 1.5)
  else if (speed < DRIFT.min) target = DRIFT.min
  if (target === speed) return
  if (speed < 1e-9) {
    b.vx = target
    b.vy = 0
  } else {
    b.vx *= target / speed
    b.vy *= target / speed
  }
}

/** Advances every note by `dt` seconds. Pure: the input is left untouched. */
export function stepBodies(bodies: Body[], area: FreeArea, dt: number): Body[] {
  const out = bodies.map((b) => move(b, area, dt))
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i]
      const b = out[j]
      if (!overlap(a, b)) continue
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      if (ox <= oy) {
        const dir = a.x + a.w / 2 <= b.x + b.w / 2 ? -1 : 1
        a.x += (dir * ox) / 2
        b.x -= (dir * ox) / 2
        if ((a.vx - b.vx) * -dir > 0) {
          const t = a.vx
          a.vx = b.vx * RESTITUTION
          b.vx = t * RESTITUTION
        }
      } else {
        const dir = a.y + a.h / 2 <= b.y + b.h / 2 ? -1 : 1
        a.y += (dir * oy) / 2
        b.y -= (dir * oy) / 2
        if ((a.vy - b.vy) * -dir > 0) {
          const t = a.vy
          a.vy = b.vy * RESTITUTION
          b.vy = t * RESTITUTION
        }
      }
    }
  }
  for (let i = 0; i < out.length; i++) {
    // A push apart may have nudged a note into the column or the edge: put it back.
    Object.assign(out[i], nudgeOut(out[i], area))
    settleSpeed(out[i], dt)
  }
  return out
}
