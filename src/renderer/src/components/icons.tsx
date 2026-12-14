import type { JSX } from 'react'
import { GLYPHS, type GlyphName } from './glyphShapes'

/**
 * One icon. `on` lights its dot in the dot colour (the place you are in, the persona in use);
 * otherwise the dot is drawn in the line's colour.
 */
export function Glyph(props: {
  name: GlyphName
  size?: number
  on?: boolean
  className?: string
}): JSX.Element {
  const { name, size = 16 } = props
  return (
    <svg
      className={props.className ? `glyph ${props.className}` : 'glyph'}
      data-on={props.on || undefined}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {GLYPHS[name]}
    </svg>
  )
}
