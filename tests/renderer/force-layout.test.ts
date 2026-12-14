import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PHYSICS,
  layoutGraph,
  settleFrames
} from '../../src/renderer/src/graph/forceLayout'

const nodes = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }))
const links = [
  { source: 1, target: 2 },
  { source: 2, target: 3 },
  { source: 4, target: 5 }
]
const size = { w: 600, h: 400 }
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y)

describe('layoutGraph', () => {
  it('places every node inside the box', () => {
    const at = layoutGraph(nodes, links, size)
    expect(at.size).toBe(12)
    for (const p of at.values()) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(size.w)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(size.h)
    }
  })

  it('gives the same layout for the same graph', () => {
    expect([...layoutGraph(nodes, links, size)]).toEqual([...layoutGraph(nodes, links, size)])
  })

  it('pulls linked ideas closer than unlinked ones', () => {
    const at = layoutGraph(nodes, links, size)
    const linked = dist(at.get(1)!, at.get(2)!)
    const unlinked = dist(at.get(1)!, at.get(9)!)
    expect(linked).toBeLessThan(unlinked)
  })

  it('handles an empty graph and a single idea', () => {
    expect(layoutGraph([], [], size).size).toBe(0)
    const one = layoutGraph([{ id: 7 }], [], size).get(7)!
    expect(one.x).toBeCloseTo(300, 0)
    expect(one.y).toBeCloseTo(200, 0)
  })

  it('without the box, a long chain keeps its natural shape instead of piling on an edge', () => {
    const chain = Array.from({ length: 30 }, (_, i) => ({ id: i + 1 }))
    const steps = chain.slice(1).map((n) => ({ source: n.id - 1, target: n.id }))
    const box = { w: 200, h: 200 }
    const free = layoutGraph(chain, steps, box, 300, { clamp: false })
    const xs = [...free.values()].map((p) => p.x)
    const ys = [...free.values()].map((p) => p.y)
    const spread = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    expect(spread).toBeGreaterThan(200)
  })

  it('keeps earlier ideas where they were when a new one arrives, and puts it near its link', () => {
    const nodes = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const links = [
      { source: 1, target: 2 },
      { source: 2, target: 3 }
    ]
    const before = layoutGraph(nodes, links, { w: 600, h: 600 }, 300, { clamp: false })
    const after = layoutGraph(
      [...nodes, { id: 4 }],
      [...links, { source: 4, target: 3 }],
      { w: 600, h: 600 },
      300,
      { clamp: false, previous: before }
    )
    for (const id of [1, 2, 3]) expect(after.get(id)).toEqual(before.get(id))
    const p3 = after.get(3)!
    const p4 = after.get(4)!
    expect(Math.hypot(p4.x - p3.x, p4.y - p3.y)).toBeLessThan(150)
  })

  it('pulls each idea towards its subject anchor, the same way every time', () => {
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }))
    const links = [
      { source: 1, target: 3 },
      { source: 2, target: 4 }
    ]
    const left = { x: 200, y: 500 }
    const right = { x: 800, y: 500 }
    const anchors = new Map(nodes.map((n) => [n.id, n.id % 2 ? left : right]))
    const run = (): Map<number, { x: number; y: number }> =>
      layoutGraph(nodes, links, { w: 1000, h: 1000 }, 300, { clamp: false, anchors })
    const at = run()
    const mean = (ids: number[]): number => ids.reduce((n, id) => n + at.get(id)!.x, 0) / ids.length
    const a = mean([1, 3, 5, 7, 9, 11])
    const b = mean([2, 4, 6, 8, 10, 12])
    expect(Math.abs(a - left.x)).toBeLessThan(Math.abs(a - right.x))
    expect(Math.abs(b - right.x)).toBeLessThan(Math.abs(b - left.x))
    expect([...run()]).toEqual([...at])
  })

  it('default physics reproduce the current layout', () => {
    const nodes12 = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }))
    const links12 = [
      { source: 1, target: 2 },
      { source: 2, target: 3 },
      { source: 3, target: 4 },
      { source: 4, target: 5 },
      { source: 6, target: 7 },
      { source: 7, target: 8 },
      { source: 1, target: 9 },
      { source: 10, target: 11 }
    ]
    const at = layoutGraph(nodes12, links12, { w: 600, h: 600 }, 300, {
      clamp: false,
      physics: DEFAULT_PHYSICS
    })
    expect([...at]).toMatchSnapshot()
  })

  it('stronger repulsion spreads the layout', () => {
    const spread = (repulsion: number): number => {
      const at = [
        ...layoutGraph(nodes, links, size, 300, {
          clamp: false,
          physics: { ...DEFAULT_PHYSICS, repulsion }
        }).values()
      ]
      const mx = at.reduce((n, p) => n + p.x, 0) / at.length
      const my = at.reduce((n, p) => n + p.y, 0) / at.length
      return at.reduce((n, p) => n + Math.hypot(p.x - mx, p.y - my), 0) / at.length
    }
    expect(spread(-640)).toBeGreaterThan(spread(-60))
  })

  it('a pinned idea stays exactly where it is pinned', () => {
    const at = layoutGraph(nodes, links, size, 300, {
      clamp: false,
      pins: new Map([[3, { x: 123, y: -45 }]])
    })
    expect(at.get(3)).toEqual({ x: 123, y: -45 })
  })

  it('pins for ids not in the graph are ignored', () => {
    const plain = layoutGraph(nodes, links, size, 300, { clamp: false })
    const pinned = layoutGraph(nodes, links, size, 300, {
      clamp: false,
      pins: new Map([[999, { x: 1, y: 1 }]])
    })
    expect(pinned.has(999)).toBe(false)
    expect([...pinned]).toEqual([...plain])
    const frames = settleFrames([{ id: 1 }], [], new Map([[1, { x: 5, y: 5 }]]), DEFAULT_PHYSICS, {
      pins: new Map([[999, { x: 1, y: 1 }]])
    })
    expect(frames.every((f) => !f.has(999))).toBe(true)
  })

  it('settleFrames starts at from and ends settled', () => {
    const from = new Map(nodes.map((n) => [n.id, { x: 300 + n.id, y: 200 }]))
    const frames = settleFrames(nodes, links, from, { ...DEFAULT_PHYSICS, repulsion: -640 })
    expect(frames.length).toBe(60)
    for (const n of nodes) expect(frames[0].get(n.id)).toEqual(from.get(n.id))
    const last = frames[59]
    expect(nodes.some((n) => dist(last.get(n.id)!, frames[0].get(n.id)!) > 1)).toBe(true)
  })

  it('an empty graph settles to an empty list of empty maps', () => {
    const frames = settleFrames([], [], new Map(), DEFAULT_PHYSICS)
    expect(frames.length).toBe(60)
    expect(frames.every((f) => f.size === 0)).toBe(true)
  })

  it('kin links draw similar ideas closer without being drawn links (2026-12-06)', () => {
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }))
    const kin = [
      { source: 1, target: 6 },
      { source: 6, target: 11 },
      { source: 1, target: 11 }
    ]
    const spread = (at: Map<number, { x: number; y: number }>): number => {
      const [a, b, c] = [1, 6, 11].map((id) => at.get(id)!)
      return (
        Math.hypot(a.x - b.x, a.y - b.y) +
        Math.hypot(b.x - c.x, b.y - c.y) +
        Math.hypot(a.x - c.x, a.y - c.y)
      )
    }
    const size = { w: 800, h: 800 }
    const without = layoutGraph(nodes, [], size, 300, { clamp: false })
    const withKin = layoutGraph(nodes, [], size, 300, { clamp: false, kin })
    expect(spread(withKin)).toBeLessThan(spread(without) * 0.7)
  })
})
