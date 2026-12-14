import type { CSSProperties } from 'react'

/** Rows past this arrive together, so a long list never takes long to appear. */
const MAX_STEP = 12

/**
 * A row's place in a cascade (motion design 2026-12-03): in a `.cascade` container each row rises
 * and fades in `--i` × 18 ms after the first. Only on arrival: the animation runs once, when the
 * row mounts.
 */
export function cascadeStyle(i: number): CSSProperties {
  return { '--i': Math.min(i, MAX_STEP) } as CSSProperties
}
