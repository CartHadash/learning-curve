export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export type CardSide = 'below' | 'above' | 'right' | 'left'

/** The target grown by `pad`, then clipped to the window. */
export function holeFor(target: Box, pad: number, view: { w: number; h: number }): Box {
  const x0 = Math.max(0, target.x - pad)
  const y0 = Math.max(0, target.y - pad)
  const x1 = Math.min(view.w, target.x + target.w + pad)
  const y1 = Math.min(view.h, target.y + target.h + pad)
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }
}

/** The part of `box` inside `within` (empty, at the nearest edge, when they don't meet). */
export function clipBox(box: Box, within: Box): Box {
  const x0 = Math.max(box.x, within.x)
  const y0 = Math.max(box.y, within.y)
  const x1 = Math.min(box.x + box.w, within.x + within.w)
  const y1 = Math.min(box.y + box.h, within.y + within.h)
  return {
    x: Math.min(x0, within.x + within.w),
    y: Math.min(y0, within.y + within.h),
    w: Math.max(0, x1 - x0),
    h: Math.max(0, y1 - y0)
  }
}

/** The narrowest a card may be squeezed to, to sit clear of the spotlight. */
export const MIN_CARD_W = 240
/** The shortest a card may be cut to (it scrolls inside) to sit clear of the spotlight. */
export const MIN_CARD_H = 160

const clamp = (v: number, size: number, extent: number, margin: number): number =>
  Math.max(margin, Math.min(v, extent - margin - size))

/** Where the explanation card goes relative to the spotlight: below, above, right, then left, the
 *  first side it fits on; if none, the side where it covers the hole least. Kept inside the window. */
export function placeCard(
  hole: Box,
  card: { w: number; h: number },
  view: { w: number; h: number },
  gap = 16,
  margin = 12,
  narrowest = MIN_CARD_W
): { x: number; y: number; side: CardSide; w?: number; h?: number } {
  const roomBelow = view.h - (hole.y + hole.h)
  const roomAbove = hole.y
  const roomRight = view.w - (hole.x + hole.w)
  const roomLeft = hole.x
  const fitsX = card.w <= view.w - 2 * margin
  const fitsY = card.h <= view.h - 2 * margin
  const fits: Record<CardSide, boolean> = {
    below: fitsX && roomBelow - gap - margin >= card.h,
    above: fitsX && roomAbove - gap - margin >= card.h,
    right: fitsY && roomRight - gap - margin >= card.w,
    left: fitsY && roomLeft - gap - margin >= card.w
  }
  const order: CardSide[] = ['below', 'above', 'right', 'left']
  const rawFor = (side: CardSide): { x: number; y: number } => {
    const cx = hole.x + hole.w / 2 - card.w / 2
    const cy = hole.y + hole.h / 2 - card.h / 2
    return side === 'below'
      ? { x: cx, y: hole.y + hole.h + gap }
      : side === 'above'
        ? { x: cx, y: hole.y - gap - card.h }
        : side === 'right'
          ? { x: hole.x + hole.w + gap, y: cy }
          : { x: hole.x - gap - card.w, y: cy }
  }
  const landed = (s: CardSide): { x: number; y: number } => {
    const raw = rawFor(s)
    return { x: clamp(raw.x, card.w, view.w, margin), y: clamp(raw.y, card.h, view.h, margin) }
  }
  const coverage = (s: CardSide): number => {
    const at = landed(s)
    const w = Math.min(at.x + card.w, hole.x + hole.w) - Math.max(at.x, hole.x)
    const h = Math.min(at.y + card.h, hole.y + hole.h) - Math.max(at.y, hole.y)
    return w > 0 && h > 0 ? w * h : 0
  }
  // The first side that fits; if none, the side whose card, once kept inside the window, covers
  // the hole least (ties go in the order above).
  const side =
    order.find((s) => fits[s]) ??
    order.reduce((best, s) => (coverage(s) < coverage(best) ? s : best))
  // No side had room, and the card would sit over the hole's edge: beside the hole, take the
  // width the gap leaves (never under `narrowest`) so it stays clear of the target.
  if (!fits[side] && (side === 'left' || side === 'right')) {
    const room = (side === 'left' ? roomLeft : roomRight) - gap - margin
    if (room >= narrowest && room < card.w) {
      return { ...placeCard(hole, { w: room, h: card.h }, view, gap, margin, narrowest), w: room }
    }
  }
  // Still no room clear of the hole (a small window, 2026-12-19): the card takes the bigger gap
  // above or below it, as tall as that gap, and scrolls inside, rather than cover what it explains.
  if (!fits[side]) {
    const below = roomBelow >= roomAbove
    const room = (below ? roomBelow : roomAbove) - gap - margin
    if (room >= MIN_CARD_H && fitsX) {
      const x = clamp(hole.x + hole.w / 2 - card.w / 2, card.w, view.w, margin)
      const y = below ? hole.y + hole.h + gap : margin
      return { x, y, side: below ? 'below' : 'above', h: Math.min(room, card.h) }
    }
  }
  return { ...landed(side), side }
}
