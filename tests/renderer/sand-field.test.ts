import { describe, expect, it } from 'vitest'
import { REACH, SandField, type Box } from '../../src/renderer/src/sand/field'

const run = (
  f: SandField,
  seconds: number,
  pointer: { x: number; y: number } | null = null
): void => {
  for (let t = 0; t < seconds * 60; t++) f.step(1 / 60, pointer)
}
const restsWithin = (f: SandField, seconds: number): boolean => {
  for (let t = 0; t < seconds * 60; t++) {
    f.step(1 / 60, null)
    if (f.resting()) return true
  }
  return false
}
const segs = (fills: number[], w = 60): Box[] =>
  fills.map((fill, i) => ({ x: i * (w + 4), y: 0, w, h: 10, fill }))

describe('SandField (motion design 2026-12-03)', () => {
  it('lays every grain inside the filled part of a box', () => {
    const boxes = segs([1, 0.4, 0])
    const f = new SandField({ boxes, density: 0.1, seed: 1, maxGrains: 500 })
    expect(f.grains().length).toBeGreaterThan(0)
    for (const g of f.grains()) {
      const b = boxes.find(
        (b) => g.x >= b.x && g.x <= b.x + b.w * b.fill && g.y >= b.y && g.y <= b.y + b.h
      )
      expect(b?.fill ?? 0).toBeGreaterThan(0)
    }
    expect(f.resting()).toBe(true)
  })

  it('a grain within reach of the pointer moves away from it in one step', () => {
    const f = new SandField({ boxes: segs([1]), density: 0.1, seed: 2, maxGrains: 500 })
    const p = { x: 30, y: 5 }
    const near = f
      .grains()
      .map((g, i) => ({ i, d: Math.hypot(g.x - p.x, g.y - p.y) }))
      .filter((n) => n.d < REACH)
    expect(near.length).toBeGreaterThan(0)
    f.step(1 / 60, p)
    const after = f.grains()
    for (const n of near) {
      const g = after[n.i]
      expect(Math.hypot(g.x - p.x, g.y - p.y)).toBeGreaterThan(n.d)
    }
    expect(f.resting()).toBe(false)
  })

  it('comes to rest within 3 s once the pointer leaves', () => {
    const f = new SandField({ boxes: segs([1, 1]), density: 0.1, seed: 3, maxGrains: 500 })
    run(f, 0.5, { x: 30, y: 5 })
    expect(restsWithin(f, 3)).toBe(true)
  })

  it('a fuller box sets grains flowing into its new part within 2 s', () => {
    const boxes = segs([1, 0.4, 0])
    const f = new SandField({ boxes, density: 0.1, seed: 4, maxGrains: 500 })
    const b = boxes[1]
    const inNewPart = (): number =>
      f
        .grains()
        .filter((g) => g.x > b.x + b.w * 0.5 && g.x <= b.x + b.w && g.y >= b.y && g.y <= b.y + b.h)
        .length
    expect(inNewPart()).toBe(0)
    f.setBoxes(segs([1, 1, 0.4]))
    expect(f.resting()).toBe(false)
    run(f, 2)
    expect(inNewPart()).toBeGreaterThan(10)
  })

  it('a box of width 0 makes no grains and does not throw', () => {
    const f = new SandField({
      boxes: [{ x: 0, y: 0, w: 0, h: 10, fill: 1 }],
      density: 0.1,
      maxGrains: 500
    })
    expect(f.grains()).toHaveLength(0)
    expect(() => run(f, 0.2, { x: 0, y: 5 })).not.toThrow()
    f.setBoxes([])
    expect(f.grains()).toHaveLength(0)
  })

  it('caps 25 boxes at maxGrains and keeps them inside their boxes', () => {
    const boxes = segs(
      Array.from({ length: 25 }, () => 1),
      30
    )
    const f = new SandField({ boxes, density: 0.5, seed: 5, maxGrains: 400 })
    expect(f.grains().length).toBeLessThanOrEqual(400)
    run(f, 1, { x: 100, y: 5 })
    for (const g of f.grains())
      expect(
        boxes.some((b) => g.x >= b.x && g.x <= b.x + b.w && g.y >= b.y && g.y <= b.y + b.h)
      ).toBe(true)
  })

  it('a plan of one step works too', () => {
    const f = new SandField({ boxes: segs([0.4], 400), density: 0.1, seed: 6, maxGrains: 500 })
    expect(f.grains().length).toBeGreaterThan(0)
  })

  it('shed(0.5) halves the grains, and a later setBoxes keeps the lower count', () => {
    const f = new SandField({ boxes: segs([1, 1]), density: 0.1, seed: 7, maxGrains: 500 })
    const before = f.grains().length
    f.shed(0.5)
    expect(f.grains().length).toBe(Math.round(before / 2))
    f.setBoxes(segs([1, 1]))
    expect(f.grains().length).toBeLessThanOrEqual(Math.round(before / 2))
  })

  it('the same seed gives the same grains', () => {
    const a = new SandField({ boxes: segs([1, 0.4]), density: 0.1, seed: 9, maxGrains: 500 })
    const b = new SandField({ boxes: segs([1, 0.4]), density: 0.1, seed: 9, maxGrains: 500 })
    expect(a.grains()).toEqual(b.grains())
  })

  it('shift moves the grains and wraps them around the box', () => {
    const box = { x: 0, y: 0, w: 100, h: 100, fill: 1 }
    const f = new SandField({ boxes: [box], density: 0.01, seed: 10, maxGrains: 500 })
    const before = f.grains().map((g) => g.x)
    f.shift(20, 0)
    const after = f.grains().map((g) => g.x)
    after.forEach((x, i) => {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(100)
      expect(Math.abs(((x - before[i] + 100) % 100) - 20)).toBeLessThan(1e-6)
    })
    expect(f.resting()).toBe(true)
  })

  it('grows every grain by the grain size it is given', () => {
    const radii = (grainSize?: number): number[] =>
      new SandField({ boxes: segs([1]), density: 0.1, seed: 5, maxGrains: 500, grainSize })
        .grains()
        .map((g) => g.r)
    const plain = radii()
    const big = radii(1.5)
    expect(big.length).toBe(plain.length)
    big.forEach((r, i) => expect(r).toBeCloseTo(plain[i] * 1.5))
  })

  it('comes to rest within 3 s while the pointer stays still over it (a parked mouse)', () => {
    const f = new SandField({ boxes: segs([1, 1]), density: 0.1, seed: 6, maxGrains: 500 })
    const p = { x: 30, y: 5 }
    let rested = false
    for (let t = 0; t < 3 * 60 && !rested; t++) {
      f.step(1 / 60, p)
      rested = f.resting()
    }
    expect(rested).toBe(true)
    // Moving the mouse again stirs the grains it reaches.
    f.step(1 / 60, { x: 34, y: 5 })
    expect(f.resting()).toBe(false)
  })
})

describe('SandField on the graph (living graph design 2026-12-04)', () => {
  // Map coordinates: one 400 × 400 field, grains laid evenly.
  const plain = (): SandField =>
    new SandField({
      boxes: [{ x: 0, y: 0, w: 400, h: 400, fill: 1 }],
      density: 0.02,
      seed: 3,
      maxGrains: 5000
    })
  const near = (f: SandField, x: number, y: number, within: number): number[] =>
    f
      .grains()
      .map((g) => Math.hypot(g.x - x, g.y - y))
      .filter((d) => d < within)
      .sort((a, b) => a - b)

  // As sparse as the graph really is: about one grain per 1000 map px² (a window's worth of
  // grains spread over the ideas and a margin round them). Denser test sand hid that the shapes
  // were too faint to see.
  const sparse = (): SandField =>
    new SandField({
      boxes: [{ x: 0, y: 0, w: 400, h: 400, fill: 1 }],
      density: 0.001,
      seed: 3,
      maxGrains: 5000
    })

  it('counts as calm with the mouse parked on the sand, once the grains under it are still', () => {
    // A resting pointer holds the grains under it away from home; that is not motion
    // (final review 2026-12-04: a parked mouse kept the graph's loop at full speed).
    const f = plain()
    run(f, 5)
    const g = f.grains()[40]
    const at = { x: g.x + 2, y: g.y }
    run(f, 10, at)
    expect(f.calm()).toBe(true)
  })

  it('gathers enough grains near a strong idea to draw a ring of about 18', () => {
    const f = sparse()
    f.setAnchors([{ x: 200, y: 200, kind: 'gather' }])
    run(f, 3)
    const d = near(f, 200, 200, 30)
    // A ring you can see: a grain every few px round its 113 px.
    expect(d.length).toBeGreaterThanOrEqual(20)
    const median = d[Math.floor(d.length / 2)]
    expect(Math.abs(median - 18)).toBeLessThanOrEqual(6)
  })

  it('thins the sand round a fading idea, but keeps some of it (his feedback 2026-12-06)', () => {
    const before = near(sparse(), 200, 200, 60).length
    const f = sparse()
    f.setAnchors([{ x: 200, y: 200, kind: 'erode' }])
    run(f, 3)
    const after = near(f, 200, 200, 60).length
    expect(after).toBeGreaterThan(0)
    expect(after).toBeLessThanOrEqual(Math.ceil(before * 0.65))
    expect(restsWithin(f, 2)).toBe(true)
  })

  it('an idea that is neither strong nor fading gets a ring too, not far below a strong one', () => {
    // He saw sand pile up round the crowded ideas only; every idea gets some now.
    const strong = sparse()
    strong.setAnchors([{ x: 200, y: 200, kind: 'gather' }])
    run(strong, 3)
    const plain = sparse()
    plain.setAnchors([{ x: 200, y: 200, kind: 'settle' }])
    run(plain, 3)
    const s = near(strong, 200, 200, 32).length
    const p = near(plain, 200, 200, 32).length
    expect(p).toBeGreaterThanOrEqual(12)
    expect(s / p).toBeLessThanOrEqual(2)
  })

  it('a crowd of strong ideas leaves a lone idea nearby its own sand', () => {
    const f = sparse()
    f.setAnchors([
      { x: 120, y: 200, kind: 'gather' },
      { x: 135, y: 215, kind: 'gather' },
      { x: 110, y: 225, kind: 'gather' },
      { x: 270, y: 200, kind: 'settle' }
    ])
    run(f, 3)
    expect(near(f, 270, 200, 32).length).toBeGreaterThanOrEqual(10)
  })

  it('a ripple runs out through the grains within 120, and they all come home', () => {
    const f = plain()
    const before = f.grains().map((g) => ({ x: g.x, y: g.y }))
    f.ripple(200, 200)
    run(f, 0.4)
    const moved = (i: number): boolean =>
      Math.hypot(f.grains()[i].x - before[i].x, f.grains()[i].y - before[i].y) > 1
    const inside = before
      .map((_, i) => i)
      .filter((i) => Math.hypot(before[i].x - 200, before[i].y - 200) < 120)
    const outside = before
      .map((_, i) => i)
      .filter((i) => Math.hypot(before[i].x - 200, before[i].y - 200) > 170)
    expect(inside.filter(moved).length).toBeGreaterThan(inside.length / 3)
    expect(outside.filter(moved)).toEqual([])
    expect(restsWithin(f, 3)).toBe(true)
  })

  it('a drag stirs the grains near it along its way', () => {
    const f = plain()
    const before = f.grains().map((g) => g.x)
    f.stir(200, 200, 30, 0)
    run(f, 0.1)
    const pushed = f
      .grains()
      .filter((g, i) => Math.hypot(before[i] - 200, g.y - 200) < 20 && g.x - before[i] > 1)
    expect(pushed.length).toBeGreaterThan(0)
    expect(restsWithin(f, 3)).toBe(true)
  })

  it('drifts faintly while asked, and rests once it stops', () => {
    const f = plain()
    f.drift(true)
    run(f, 2)
    expect(f.resting()).toBe(false)
    f.drift(false)
    expect(restsWithin(f, 3)).toBe(true)
  })
})

describe('SandField as a heap under a line (new look, batch 5)', () => {
  // A line that climbs from the bottom left to the top right of the box.
  const slope = (u: number): number => 1 - u
  const heap = (fill: number, extra: Partial<Box> = {}): Box => ({
    x: 0,
    y: 0,
    w: 200,
    h: 40,
    fill,
    top: slope,
    ...extra
  })

  it('lays every grain under the line, inside the filled part', () => {
    const f = new SandField({ boxes: [heap(0.5)], density: 0.2, seed: 3, maxGrains: 5000 })
    expect(f.grains().length).toBeGreaterThan(50)
    for (const g of f.grains()) {
      expect(g.x).toBeLessThanOrEqual(100)
      expect(g.y / 40).toBeGreaterThanOrEqual(slope(g.x / 200) - 1e-9)
    }
    expect(f.resting()).toBe(true)
  })

  it('holds as many grains as the area under the line, not the whole box', () => {
    const count = (fill: number): number =>
      new SandField({ boxes: [heap(fill)], density: 0.2, seed: 3, maxGrains: 5000 }).grains().length
    // Under this line a full box is half sand, and its first half holds a quarter of that.
    expect(count(1)).toBeCloseTo(200 * 40 * 0.5 * 0.2, -1)
    expect(count(0.5) / count(1)).toBeCloseTo(0.25, 1)
  })

  it('a fuller heap keeps its grains where they are, and new ones fall in from above', () => {
    const f = new SandField({ boxes: [heap(0.4)], density: 0.2, seed: 4, maxGrains: 5000 })
    const before = f.grains().map((g) => [g.x, g.y])
    f.setBoxes([heap(0.8)])
    const after = f.grains()
    // The old grains have not moved.
    before.forEach(([x, y], i) => {
      expect(after[i].x).toBe(x)
      expect(after[i].y).toBe(y)
    })
    // The new ones wait over the top of the box, above the part that just filled.
    const fresh = after.slice(before.length)
    expect(fresh.length).toBeGreaterThan(before.length)
    for (const g of fresh) {
      expect(g.y).toBeLessThan(0)
      expect(g.x).toBeGreaterThanOrEqual(80)
      expect(g.x).toBeLessThanOrEqual(160)
    }
    expect(f.resting()).toBe(false)
    expect(restsWithin(f, 3)).toBe(true)
    for (const g of f.grains()) expect(g.y / 40).toBeGreaterThanOrEqual(slope(g.x / 200) - 0.02)
  })

  it('a heap that shrinks loses the grains past its edge', () => {
    const f = new SandField({ boxes: [heap(1)], density: 0.2, seed: 5, maxGrains: 5000 })
    f.setBoxes([heap(0.3)])
    for (const g of f.grains()) expect(g.x).toBeLessThanOrEqual(60)
  })

  it('reaches as far as it is told: a wider reach moves grains the default leaves alone', () => {
    const at = { x: 100, y: 30 }
    const moved = (reach?: number): number => {
      const f = new SandField({ boxes: [heap(1)], density: 0.2, seed: 7, maxGrains: 5000, reach })
      const was = f.grains().map((g) => [g.x, g.y])
      f.step(1 / 60, at)
      return f.grains().filter((g, i) => g.x !== was[i][0] || g.y !== was[i][1]).length
    }
    expect(moved(16)).toBeGreaterThan(moved())
    expect(moved()).toBeGreaterThan(0)
    expect(REACH).toBe(8)
  })

  it('setDensity changes how many grains the next placing asks for', () => {
    const f = new SandField({ boxes: [heap(1)], density: 0.1, seed: 8, maxGrains: 5000 })
    const n = f.grains().length
    f.setDensity(0.2)
    f.setBoxes([heap(1)])
    expect(f.grains().length).toBeCloseTo(2 * n, -1)
  })
})
