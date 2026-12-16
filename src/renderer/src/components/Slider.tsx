import {
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type JSX,
  type PointerEvent
} from 'react'
import { confidenceColour } from './confidenceColour'

/**
 * The app's slider: a thin line, filled in ink up to a round handle that glides to its place. It
 * is a plain range input underneath, so the keyboard, the screen reader and the tests see what
 * they always saw; the line, the fill and the handle are drawn over it for the eye only. `fill`
 * (0 to 1) says how far the fill reaches when that is not simply the value: an unanswered
 * confidence bar is empty wherever its handle sits.
 *
 * While it is held, the handle stays under the pointer instead of jumping from step to step; let
 * go, and it glides to the step it landed on (run 2 of the new build, 2026-12-12).
 *
 * `tone="confidence"` colours a confidence bar: the fill shows a red-amber-green gradient up to the
 * handle, and the handle takes the colour at its place, live while it is held (v0.2.0). Other
 * sliders stay in ink.
 *
 * Plain since 2026-12-11 (his note: no sand on a slider). It was a sand track in the new look's
 * batch 2.
 */
export function Slider({
  fill,
  tone,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  fill?: number
  tone?: 'confidence'
}): JSX.Element {
  const min = Number(input.min ?? 0)
  const max = Number(input.max ?? 100)
  const at = max > min ? (Number(input.value ?? min) - min) / (max - min) : 0
  const unit = (n: number): number => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))
  // Where the pointer holds the handle (0 to 1 along the line); null when it is not held.
  const [held, setHeld] = useState<number | null>(null)
  const follow = (e: PointerEvent<HTMLSpanElement>): void => {
    if (input.disabled) return
    const box = e.currentTarget.getBoundingClientRect()
    const thumb = parseFloat(getComputedStyle(e.currentTarget).getPropertyValue('--thumb')) || 22
    if (box.width > thumb) setHeld(unit((e.clientX - box.left - thumb / 2) / (box.width - thumb)))
  }
  const release = (): void => setHeld(null)
  return (
    <span
      className="slider"
      data-held={held !== null || undefined}
      data-tone={tone}
      style={
        {
          '--at': unit(held ?? at),
          '--p': unit(held ?? fill ?? at),
          ...(tone === 'confidence' && { '--tone': confidenceColour(unit(held ?? at)) })
        } as CSSProperties
      }
      onPointerDown={follow}
      onPointerMove={held === null ? undefined : follow}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <i className="slider-rail" aria-hidden="true">
        <i className="slider-fill" />
      </i>
      <input type="range" {...input} />
      <i className="slider-thumb" aria-hidden="true" />
    </span>
  )
}
