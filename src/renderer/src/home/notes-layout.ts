/**
 * Where the start screen's margin notes may sit (start screen and living graph design 2026-12-04,
 * goal 1; spread out in controls and polish 2026-12-05): anywhere in the empty space around the
 * centre column, spread apart, never on the column.
 */

/** A free area, in the pane's own coordinates (0, 0 is the pane's top left). */
export interface Zone {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** What the notes may fill: `bounds` is the pane inset by the pad, `block` the column grown by it. */
export interface FreeArea {
  bounds: Zone
  block: Zone
}

/**
 * Both rects are in viewport coordinates; the result is in the pane's own coordinates. `top` is a
 * strip at the top the notes leave alone (the week's piles, new look batch 4).
 */
export function freeArea(pane: DOMRect, column: DOMRect, pad = 24, top = 0): FreeArea {
  return {
    bounds: { x0: pad, y0: pad + top, x1: pane.width - pad, y1: pane.height - pad },
    block: {
      x0: column.left - pane.left - pad,
      y0: column.top - pane.top - pad,
      x1: column.right - pane.left + pad,
      y1: column.bottom - pane.top + pad
    }
  }
}

const CANDIDATES = 40
const GAP = 6
const JITTER = 30

function overlapsBlock(b: Box, z: Zone): boolean {
  return b.x < z.x1 && b.x + b.w > z.x0 && b.y < z.y1 && b.y + b.h > z.y0
}

/** Whether two notes touch or sit closer than a small gap. */
function overlapsBox(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y
  )
}

/**
 * A spot for each note, in order, or null where none fits. Each note takes the best of a few random
 * candidates wholly inside the bounds, off the column and clear of the notes placed: the one farthest from the notes already
 * placed and from the column, with a little randomness so layouts differ.
 */
export function spreadNotes(
  sizes: Array<{ w: number; h: number }>,
  area: FreeArea,
  rand: () => number,
  taken: Box[] = []
): Array<{ x: number; y: number } | null> {
  const { bounds, block } = area
  const placed = [...taken]
  return sizes.map(({ w, h }) => {
    const spanX = bounds.x1 - bounds.x0 - w
    const spanY = bounds.y1 - bounds.y0 - h
    if (spanX < 0 || spanY < 0) return null
    let best: { x: number; y: number; score: number } | null = null
    for (let i = 0; i < CANDIDATES; i++) {
      const box = {
        x: Math.round(bounds.x0 + rand() * spanX),
        y: Math.round(bounds.y0 + rand() * spanY),
        w,
        h
      }
      const jitter = rand() * JITTER
      // Never on the column, and never on a note already placed (no room means no spot).
      if (overlapsBlock(box, block) || placed.some((o) => overlapsBox(o, box))) continue
      const cx = box.x + w / 2
      const cy = box.y + h / 2
      let score = placed.length ? Infinity : 0
      for (const o of placed)
        score = Math.min(score, Math.hypot(cx - (o.x + o.w / 2), cy - (o.y + o.h / 2)))
      score += jitter
      if (!best || score > best.score) best = { x: box.x, y: box.y, score }
    }
    if (!best) return null
    placed.push({ x: best.x, y: best.y, w, h })
    return { x: best.x, y: best.y }
  })
}

/** Moves a box the shortest way out of the column, then back inside the bounds. */
export function nudgeOut(b: Box, area: FreeArea): { x: number; y: number } {
  const { bounds, block } = area
  let { x, y } = b
  if (overlapsBlock(b, block)) {
    const moves = [
      { x: block.x0 - b.w, y, d: b.x + b.w - block.x0 },
      { x: block.x1, y, d: block.x1 - b.x },
      { x, y: block.y0 - b.h, d: b.y + b.h - block.y0 },
      { x, y: block.y1, d: block.y1 - b.y }
    ]
    const m = moves.reduce((a, c) => (c.d < a.d ? c : a))
    x = m.x
    y = m.y
  }
  x = Math.min(Math.max(x, bounds.x0), Math.max(bounds.x0, bounds.x1 - b.w))
  y = Math.min(Math.max(y, bounds.y0), Math.max(bounds.y0, bounds.y1 - b.h))
  return { x, y }
}

function fitsArea(b: Box, area: FreeArea): boolean {
  const { bounds, block } = area
  const inside =
    b.x >= bounds.x0 && b.y >= bounds.y0 && b.x + b.w <= bounds.x1 && b.y + b.h <= bounds.y1
  return inside && !overlapsBlock(b, block)
}

const hits = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

/**
 * Where notes already on screen go when the room for them changes (the window resized, or the
 * column grew): each is scaled by `scale` (new pane size over old) and nudged out of the column.
 * One that still does not fit (the gap beside the column narrower than it) or lands on a note kept
 * before it is placed again with `spreadNotes`; null where nothing fits, so it is hidden.
 */
export function refitNotes(
  boxes: Box[],
  area: FreeArea,
  scale: { x: number; y: number },
  rand: () => number
): Array<{ x: number; y: number } | null> {
  const kept: Box[] = []
  const out: Array<{ x: number; y: number } | null> = boxes.map(() => null)
  const again: number[] = []
  boxes.forEach((b, i) => {
    const p = nudgeOut({ ...b, x: b.x * scale.x, y: b.y * scale.y }, area)
    const box = { ...p, w: b.w, h: b.h }
    if (fitsArea(box, area) && !kept.some((o) => hits(o, box))) {
      kept.push(box)
      out[i] = p
    } else again.push(i)
  })
  const spots = spreadNotes(
    again.map((i) => ({ w: boxes[i].w, h: boxes[i].h })),
    area,
    rand,
    kept
  )
  again.forEach((i, k) => (out[i] = spots[k]))
  return out
}
