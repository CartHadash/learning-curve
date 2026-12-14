import { describe, expect, it } from 'vitest'
import { DRIFT, newVelocity, stepBodies, type Body } from '../../src/renderer/src/home/notes-motion'

const area = {
  bounds: { x0: 0, y0: 0, x1: 1200, y1: 800 },
  block: { x0: 400, y0: 150, x1: 800, y1: 650 }
}
const body = (o: Partial<Body>): Body => ({ x: 100, y: 100, w: 160, h: 60, vx: 0, vy: 0, ...o })
const hits = (a: Body, b: Body): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const blockBox = (): Body => ({
  x: area.block.x0,
  y: area.block.y0,
  w: area.block.x1 - area.block.x0,
  h: area.block.y1 - area.block.y0,
  vx: 0,
  vy: 0
})

describe('stepBodies', () => {
  it('drifts at a few pixels a second', () => {
    const [b] = stepBodies([body({ vx: 5 })], area, 1)
    expect(b.x).toBeCloseTo(105)
  })

  it('does not change its input', () => {
    const input = [body({ vx: 5 })]
    const out = stepBodies(input, area, 0.1)
    expect(input[0].x).toBe(100)
    expect(out[0]).not.toBe(input[0])
  })

  it('bounces off the pane edge', () => {
    const [b] = stepBodies([body({ x: 1200 - 160, vx: 5 })], area, 0.1)
    expect(b.vx).toBeLessThan(0)
    expect(b.x + b.w).toBeLessThanOrEqual(1200)
  })

  it('bounces off the column and never enters it', () => {
    let bodies = [body({ x: 400 - 160 - 10, y: 300, vx: 5, vy: 1 })]
    for (let i = 0; i < 100; i++) {
      bodies = stepBodies(bodies, area, 0.1)
      expect(hits(bodies[0], blockBox())).toBe(false)
    }
    expect(bodies[0].vx).toBeLessThan(0)
  })

  it('reflects off the column from the side it came from (from below)', () => {
    let bodies = [body({ x: 500, y: 650 + 10, vx: 0, vy: -5 })]
    for (let i = 0; i < 50; i++) {
      bodies = stepBodies(bodies, area, 0.1)
      expect(hits(bodies[0], blockBox())).toBe(false)
    }
    expect(bodies[0].vy).toBeGreaterThan(0)
  })

  it('separates overlapping notes and sends them apart', () => {
    const a = body({ x: 100, y: 100, vx: 5 })
    const b = body({ x: 250, y: 100, vx: -5 })
    const [na, nb] = stepBodies([a, b], area, 0.1)
    expect(hits(na, nb)).toBe(false)
    expect(na.vx).toBeLessThan(0)
    expect(nb.vx).toBeGreaterThan(0)
  })

  it('keeps speeds between the drift limits', () => {
    let fast = [body({ x: 100, y: 100, vx: 40 })]
    let slow = [body({ x: 100, y: 700, vx: 0.1 })]
    for (let i = 0; i < 60; i++) {
      fast = stepBodies(fast, area, 0.1)
      slow = stepBodies(slow, area, 0.1)
    }
    expect(Math.hypot(fast[0].vx, fast[0].vy)).toBeLessThanOrEqual(DRIFT.max + 0.5)
    expect(Math.hypot(slow[0].vx, slow[0].vy)).toBeGreaterThanOrEqual(DRIFT.min - 0.01)
  })

  it('never rotates or changes size', () => {
    const [b] = stepBodies([body({ vx: 5 })], area, 0.1)
    expect([b.w, b.h]).toEqual([160, 60])
    expect(Object.keys(b).sort()).toEqual(['h', 'vx', 'vy', 'w', 'x', 'y'])
  })
})

describe('newVelocity', () => {
  it('picks a speed within the drift limits', () => {
    let s = 3
    const rand = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 2 ** 32
    }
    for (let i = 0; i < 50; i++) {
      const v = newVelocity(rand)
      const sp = Math.hypot(v.vx, v.vy)
      expect(sp).toBeGreaterThanOrEqual(DRIFT.min - 1e-9)
      expect(sp).toBeLessThanOrEqual(DRIFT.max + 1e-9)
    }
  })
})
