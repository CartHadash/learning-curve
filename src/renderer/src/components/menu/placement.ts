export type Side = 'below' | 'above'
export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** Where a menu goes relative to the pill that opened it: left edges aligned, on the preferred side
 *  unless it only fits on the other, and kept inside the window. */
export function placeMenu(
  anchor: Rect,
  menu: { w: number; h: number },
  view: { w: number; h: number },
  prefer: Side,
  gap = 6,
  margin = 8
): { x: number; y: number; side: Side; originX: number } {
  const belowY = anchor.top + anchor.height + gap
  const aboveY = anchor.top - gap - menu.h
  const fitsBelow = belowY + menu.h <= view.h - margin
  const fitsAbove = aboveY >= margin
  let side: Side = prefer
  if (prefer === 'below' && !fitsBelow && fitsAbove) side = 'above'
  else if (prefer === 'above' && !fitsAbove && fitsBelow) side = 'below'
  else if (!fitsBelow && !fitsAbove) {
    // Neither fits: take the side with more room.
    const roomBelow = view.h - (anchor.top + anchor.height)
    side = roomBelow >= anchor.top ? 'below' : 'above'
  }
  const x = Math.max(margin, Math.min(anchor.left, view.w - margin - menu.w))
  const y = side === 'below' ? belowY : aboveY
  return { x, y, side, originX: anchor.left + anchor.width / 2 - x }
}
