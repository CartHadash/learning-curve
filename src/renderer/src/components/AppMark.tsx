import type { JSX } from 'react'
import { APP_MARK } from './appMarkShape'

/**
 * The app's mark, flat (new look design 2026-12-10, "Logo"): the l as one even line in the text
 * colour, and its violet dot. Drawn inline, not as an image, so the l follows the theme's text
 * colour. The app icon is the same letter made of glass.
 */
export function AppMark({ size = 22 }: { size?: number }): JSX.Element {
  const { viewBox, path, width, dot } = APP_MARK
  return (
    <svg className="app-mark" viewBox={viewBox} width={size} height={size} aria-hidden="true">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={dot.cx} cy={dot.cy} r={dot.r} fill="var(--mark-dot, #a78bfa)" />
    </svg>
  )
}
