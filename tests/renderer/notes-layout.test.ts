import { describe, expect, it } from 'vitest'
import {
  freeArea,
  nudgeOut,
  refitNotes,
  spreadNotes
} from '../../src/renderer/src/home/notes-layout'

/** A small seeded random source, so each run of the property test is the same. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const rect = (x: number, y: number, w: number, h: number): DOMRect =>
  ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }) as DOMRect

const hit = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

describe('spread placement', () => {
  const area = {
    bounds: { x0: 0, y0: 0, x1: 1200, y1: 800 },
    block: { x0: 400, y0: 150, x1: 800, y1: 650 }
  }
  const inside = (p: { x: number; y: number }, w: number, h: number): boolean =>
    p.x >= area.bounds.x0 &&
    p.y >= area.bounds.y0 &&
    p.x + w <= area.bounds.x1 &&
    p.y + h <= area.bounds.y1
  const onBlock = (p: { x: number; y: number }, w: number, h: number): boolean =>
    hit(
      { ...p, w, h },
      {
        x: area.block.x0,
        y: area.block.y0,
        w: area.block.x1 - area.block.x0,
        h: area.block.y1 - area.block.y0
      }
    )
  const minDistance = (spots: Array<{ x: number; y: number }>): number => {
    let min = Infinity
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++)
        min = Math.min(min, Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y))
    return min
  }

  it('freeArea insets the pane and grows the column, in pane coordinates', () => {
    const a = freeArea(rect(64, 10, 1376, 900), rect(412, 260, 680, 400), 24)
    expect(a.bounds).toEqual({ x0: 24, y0: 24, x1: 1376 - 24, y1: 900 - 24 })
    expect(a.block).toEqual({ x0: 348 - 24, y0: 250 - 24, x1: 1028 + 24, y1: 650 + 24 })
  })

  it('places notes anywhere outside the column, never on it or off the pane', () => {
    const sizes = Array.from({ length: 8 }, () => ({ w: 160, h: 60 }))
    const spots = spreadNotes(sizes, area, seeded(5))
    expect(spots.every(Boolean)).toBe(true)
    for (const p of spots) {
      expect(inside(p!, 160, 60)).toBe(true)
      expect(onBlock(p!, 160, 60)).toBe(false)
    }
  })

  it('spreads notes out instead of clustering (seeds 1 to 20)', () => {
    const sizes = Array.from({ length: 6 }, () => ({ w: 160, h: 60 }))
    for (let seed = 1; seed <= 20; seed++) {
      const spots = spreadNotes(sizes, area, seeded(seed)).map((p) => p!)
      expect(minDistance(spots)).toBeGreaterThanOrEqual(170)
    }
  })

  it('uses the space above and below the column too', () => {
    const sizes = Array.from({ length: 8 }, () => ({ w: 160, h: 60 }))
    let found = false
    for (let seed = 1; seed <= 20 && !found; seed++) {
      found = spreadNotes(sizes, area, seeded(seed)).some(
        (p) =>
          p !== null &&
          p.x < area.block.x1 &&
          p.x + 160 > area.block.x0 &&
          (p.y + 60 <= area.block.y0 || p.y >= area.block.y1)
      )
    }
    expect(found).toBe(true)
  })

  it('returns null when nothing fits', () => {
    expect(spreadNotes([{ w: 2000, h: 2000 }], area, seeded(1))).toEqual([null])
  })

  it('nudges a note out of the column the shortest way', () => {
    expect(nudgeOut({ x: 410, y: 300, w: 100, h: 50 }, area)).toEqual({ x: 300, y: 300 })
  })

  it('refit scales each note to the new pane and keeps the ones that still fit', () => {
    const boxes = [
      { x: 40, y: 40, w: 160, h: 60 },
      { x: 900, y: 700, w: 160, h: 60 }
    ]
    const half = {
      bounds: { x0: 0, y0: 0, x1: 600, y1: 400 },
      block: { x0: 200, y0: 75, x1: 400, y1: 325 }
    }
    expect(refitNotes(boxes, half, { x: 0.5, y: 0.5 }, seeded(1))).toEqual([
      { x: 20, y: 20 },
      // Scaled to (450, 350), then moved back inside the smaller pane.
      { x: 440, y: 340 }
    ])
  })

  it('refit nudges a note the column has grown into', () => {
    const grown = { ...area, block: { x0: 400, y0: 150, x1: 800, y1: 700 } }
    expect(
      refitNotes([{ x: 500, y: 680, w: 160, h: 60 }], grown, { x: 1, y: 1 }, seeded(1))
    ).toEqual([{ x: 500, y: 700 }])
  })

  it('refit places a note again when the gap beside the column is narrower than it', () => {
    // 100 px each side of the column: a 160 px note nudged out sideways would still overlap.
    const narrow = {
      bounds: { x0: 0, y0: 0, x1: 600, y1: 800 },
      block: { x0: 100, y0: 150, x1: 500, y1: 650 }
    }
    const [p] = refitNotes([{ x: 20, y: 300, w: 160, h: 60 }], narrow, { x: 1, y: 1 }, seeded(2))
    expect(p).not.toBeNull()
    expect(inside(p!, 160, 60)).toBe(true)
    expect(p!.y + 60 <= 150 || p!.y >= 650).toBe(true)
    expect(onBlock(p!, 160, 60)).toBe(false)
  })

  it('refit keeps a note off another it would land on, and hides one with nowhere to go', () => {
    const strip = {
      bounds: { x0: 0, y0: 0, x1: 400, y1: 100 },
      block: { x0: 0, y0: 90, x1: 400, y1: 100 }
    }
    const spots = refitNotes(
      [
        { x: 0, y: 0, w: 160, h: 60 },
        { x: 10, y: 10, w: 160, h: 60 },
        { x: 0, y: 0, w: 500, h: 60 }
      ],
      strip,
      { x: 1, y: 1 },
      seeded(3)
    )
    expect(spots[0]).toEqual({ x: 0, y: 0 })
    expect(hit({ ...spots[1]!, w: 160, h: 60 }, { x: 0, y: 0, w: 160, h: 60 })).toBe(false)
    expect(spots[2]).toBeNull()
  })
})

describe('small windows', () => {
  // The start column is about 560 wide and 360 tall, centred; the notes are 200 to 260 wide.
  const sizes = [
    { w: 240, h: 64 },
    { w: 210, h: 76 },
    { w: 260, h: 64 },
    { w: 220, h: 88 },
    { w: 200, h: 64 },
    { w: 250, h: 76 }
  ]
  for (const [w, h] of [
    [1024, 640],
    [900, 600]
  ]) {
    it(`never lets two notes touch at ${w} x ${h}`, () => {
      const column = rect((w - 560) / 2, (h - 360) / 2, 560, 360)
      const area = freeArea(rect(0, 0, w, h), column)
      for (let seed = 1; seed <= 200; seed++) {
        const spots = spreadNotes(sizes, area, seeded(seed))
        const boxes = spots.flatMap((p, i) => (p ? [{ ...p, ...sizes[i] }] : []))
        boxes.forEach((a, i) =>
          boxes.slice(i + 1).forEach((b) => expect(hit(a, b), `seed ${seed}`).toBe(false))
        )
      }
    })
  }
})
