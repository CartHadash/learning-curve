import { animate } from 'motion'
import type { PickedNote } from './MarginNotes'

/**
 * A picked note's title flying along a short arc into the message box (start screen and living
 * graph design 2026-12-04, goal 4). A copy of the title is lifted out of the note, rises, then
 * settles where the box's text begins, shrinking to the box's text size, and fades as it lands.
 * Resolves at once under Reduce Motion.
 */
export async function fly(
  from: DOMRect,
  to: DOMRect,
  text: string,
  font: PickedNote['font'],
  /** The box's text size, which the title shrinks (or grows) to. */
  toSize = 15
): Promise<void> {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const el = document.createElement('div')
  el.className = 'note-flyer'
  el.setAttribute('aria-hidden', 'true')
  el.textContent = text
  Object.assign(el.style, {
    left: `${from.left}px`,
    top: `${from.top}px`,
    fontFamily: font.family,
    fontSize: `${font.size}px`,
    fontStyle: font.style,
    fontWeight: font.weight
  })
  document.body.appendChild(el)
  const dx = to.left - from.left
  const dy = to.top - from.top
  const scale = toSize / font.size
  // Higher arcs for longer trips, but never a lob.
  const lift = Math.min(110, Math.abs(dy) * 0.35 + 40)
  try {
    await animate(
      el,
      {
        x: [0, dx * 0.45, dx, dx],
        y: [0, dy * 0.45 - lift, dy, dy],
        scale: [1, ((1 + scale) / 2) * 1.08, scale, scale],
        rotate: [0, dx > 0 ? -2 : 2, 0, 0],
        opacity: [1, 1, 1, 0]
      },
      { duration: 0.76, times: [0, 0.45, 0.92, 1], ease: 'easeOut' }
    )
  } finally {
    el.remove()
  }
}
