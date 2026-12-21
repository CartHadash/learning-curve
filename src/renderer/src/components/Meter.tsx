import type { JSX } from 'react'

/**
 * A small 3-bar meter (option row 2026-12-21): on the model, how fast it uses the limit; on
 * effort, how hard it thinks. Decoration only: the pill's own words carry the meaning.
 */
export function Meter({ level }: { level: 1 | 2 | 3 }): JSX.Element {
  return (
    <span className="meter" data-level={level} aria-hidden="true">
      {[1, 2, 3].map((n) => (
        <i key={n} data-on={n <= level ? '' : undefined} />
      ))}
    </span>
  )
}
