import { useLayoutEffect, type RefObject } from 'react'

/**
 * Keeps the start screen's box in the middle of the whole window, sidebar open or closed (his
 * decision, 2026-12-12). The column around the box is laid out by CSS in the space beside the
 * sidebar; this measures how far the box's centre is from the window's and shifts the column by
 * that much, through two CSS variables. It never pushes the column's top above its pane, so on a
 * short window the title stays in view.
 */
export function useWindowCentre(
  box: RefObject<HTMLElement | null>,
  column: RefObject<HTMLElement | null>
): void {
  useLayoutEffect(() => {
    const col = column.current
    const el = box.current
    const pane = col?.parentElement
    if (!col || !el || !pane) return
    let shift = { x: 0, y: 0 }
    const place = (): void => {
      const b = el.getBoundingClientRect()
      const c = col.getBoundingClientRect()
      const p = pane.getBoundingClientRect()
      // Where things are without the shift already applied.
      const boxX = b.left + b.width / 2 - shift.x
      const boxY = b.top + b.height / 2 - shift.y
      const x = window.innerWidth / 2 - boxX
      // Not above the pane's top edge, and not below its bottom one.
      const room = { up: p.top + 8 - (c.top - shift.y), down: p.bottom - 8 - (c.bottom - shift.y) }
      const y = Math.min(Math.max(window.innerHeight / 2 - boxY, room.up), Math.max(room.down, 0))
      if (Math.abs(x - shift.x) < 0.5 && Math.abs(y - shift.y) < 0.5) return
      shift = { x, y }
      col.style.setProperty('--centre-x', `${Math.round(x)}px`)
      col.style.setProperty('--centre-y', `${Math.round(y)}px`)
    }
    place()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    watch?.observe(col)
    watch?.observe(pane)
    window.addEventListener('resize', place)
    return () => {
      watch?.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [box, column])
}
