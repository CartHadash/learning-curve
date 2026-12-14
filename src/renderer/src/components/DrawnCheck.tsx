import type { JSX } from 'react'

/**
 * A check mark that draws itself and then settles with a small pop (motion design 2026-12-03),
 * for a right answer. The stroke length is normalised (pathLength 1), so CSS draws it by moving
 * the dash offset from 1 to 0.
 */
export function DrawnCheck(): JSX.Element {
  return (
    <svg className="drawn-check" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.4 6.6 L5 9.1 L9.8 3.4" pathLength={1} />
    </svg>
  )
}
