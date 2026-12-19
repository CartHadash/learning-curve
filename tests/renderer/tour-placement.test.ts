import { describe, expect, it } from 'vitest'
import { STOPS } from '../../src/renderer/src/tour/stops'
import { holeFor, placeCard } from '../../src/renderer/src/tour/placement'

const view = { w: 1200, h: 800 }
const card = { w: 360, h: 200 }

describe('STOPS', () => {
  it('has the five stops in order', () => {
    expect(STOPS.map((s) => s.id)).toEqual(['start', 'lesson', 'checks', 'graph', 'fading'])
  })
  it('carries the agreed targets, pads and tabs', () => {
    expect(STOPS.map((s) => [s.screen, s.target, s.pad, s.tab])).toEqual([
      ['home', 'composer', 14, 'learn'],
      ['lesson', 'steps', 12, 'learn'],
      ['lesson', 'check', 10, 'learn'],
      ['graph', 'map', 0, 'graph'],
      ['graph', 'fading', 26, 'graph']
    ])
  })
})

describe('holeFor', () => {
  it('grows the target by the pad', () => {
    expect(holeFor({ x: 100, y: 100, w: 50, h: 40 }, 10, view)).toEqual({
      x: 90,
      y: 90,
      w: 70,
      h: 60
    })
  })
  it('never leaves the window', () => {
    const h = holeFor({ x: -20, y: 5, w: 1300, h: 900 }, 26, view)
    expect(h.x).toBeGreaterThanOrEqual(0)
    expect(h.y).toBeGreaterThanOrEqual(0)
    expect(h.x + h.w).toBeLessThanOrEqual(view.w)
    expect(h.y + h.h).toBeLessThanOrEqual(view.h)
  })
})

describe('placeCard', () => {
  it('goes below a hole near the top', () => {
    const hole = { x: 400, y: 50, w: 400, h: 100 }
    const p = placeCard(hole, card, view)
    expect(p.side).toBe('below')
    expect(p.y).toBe(hole.y + hole.h + 16)
    expect(p.x).toBe(hole.x + hole.w / 2 - card.w / 2)
  })
  it('goes above a hole touching the bottom', () => {
    const hole = { x: 400, y: 650, w: 400, h: 150 }
    const p = placeCard(hole, card, view)
    expect(p.side).toBe('above')
    expect(p.y).toBe(hole.y - 16 - card.h)
  })
  it('goes right of a full-height hole on the left', () => {
    const hole = { x: 0, y: 0, w: 300, h: 800 }
    const p = placeCard(hole, card, view)
    expect(p.side).toBe('right')
    expect(p.x).toBe(316)
  })
  it('goes left of a full-height hole on the right', () => {
    const hole = { x: 900, y: 0, w: 300, h: 800 }
    expect(placeCard(hole, card, view).side).toBe('left')
  })
  it('keeps a card inside the window at the right edge', () => {
    const hole = { x: 1100, y: 50, w: 100, h: 60 }
    expect(placeCard(hole, card, view).x).toBeLessThanOrEqual(1200 - 12 - 360)
  })
  it('takes the side with most room when none fits', () => {
    const tiny = { w: 400, h: 300 }
    const hole = { x: 0, y: 0, w: 400, h: 100 }
    const p = placeCard(hole, { w: 380, h: 250 }, tiny)
    expect(p.side).toBe('below')
    expect(p.y).toBeLessThanOrEqual(300 - 12 - 250)
  })

  describe('when no side fits, it picks the side whose clamped card covers the hole least', () => {
    const overlap = (
      a: { x: number; y: number; w: number; h: number },
      b: { x: number; y: number; w: number; h: number }
    ): number =>
      Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

    it('1280x720, checks stop: goes above, the card clear of the hole', () => {
      const hole = { x: 257, y: 240, w: 845, h: 362 }
      const c = { w: 360, h: 229 }
      const p = placeCard(hole, c, { w: 1280, h: 720 })
      expect(p.side).toBe('above')
      expect(overlap({ x: p.x, y: p.y, ...c }, hole)).toBeLessThan(0.05 * c.w * c.h)
    })
    it('1280x720, first stop: the left clips only a sliver, below would cover the menus row', () => {
      const hole = { x: 365, y: 245, w: 660, h: 147 }
      const c = { w: 360, h: 363 }
      const p = placeCard(hole, c, { w: 1280, h: 720 })
      expect(p.side).toBe('left')
      expect(overlap({ x: p.x, y: p.y, ...c }, hole)).toBeLessThan(0.02 * c.w * c.h)
    })
    it('860x560, first stop: takes the bigger gap, cut to fit, clear of the box', () => {
      const hole = { x: 123, y: 170, w: 690, h: 146 }
      const c = { w: 360, h: 363 }
      const v = { w: 860, h: 560 }
      const p = placeCard(hole, c, v)
      expect(p.side).toBe('below')
      expect(p.y).toBeGreaterThanOrEqual(hole.y + hole.h)
      expect(p.y + (p.h ?? c.h)).toBeLessThanOrEqual(v.h - 12)
    })
  })
})

describe('the sidebar during the tour', () => {
  it('stays in on the lesson stops, where it would cover the plan tree', () => {
    for (const stop of STOPS) expect(stop.sidebar, stop.id).toBe(stop.screen !== 'lesson')
  })
})

describe('first stop in small windows', () => {
  const clear = (
    p: { x: number; y: number; w?: number },
    c: { w: number; h: number },
    hole: { x: number; y: number; w: number; h: number }
  ): boolean => {
    const w = p.w ?? c.w
    return (
      p.x + w <= hole.x || p.x >= hole.x + hole.w || p.y + c.h <= hole.y || p.y >= hole.y + hole.h
    )
  }
  // The start box is 660 wide (+14 pad each side) in the content beside a 240 sidebar.
  for (const [w, h, boxH] of [
    [1440, 900, 150],
    [1280, 800, 150],
    [1280, 720, 150],
    [1024, 640, 150]
  ]) {
    it(`the card clears the box at ${w} x ${h}`, () => {
      const cx = 240 + (w - 240) / 2
      const hole = { x: cx - 344, y: h * 0.35, w: 688, h: boxH + 28 }
      const c = { w: Math.min(360, w - 24), h: 363 }
      const p = placeCard(hole, c, { w, h })
      expect(clear(p, c, hole)).toBe(true)
    })
  }

  it('in a window too small for any side, takes the bigger gap and is cut to fit, clear of the box', () => {
    // Measured in a built app at 1024x640 (2026-12-19): the start box's hole and the card.
    const hole = { x: 168, y: 275, w: 688, h: 123 }
    const view = { w: 1024, h: 640 }
    const p = placeCard(hole, { w: 360, h: 420 }, view)
    const h = p.h ?? 420
    const clear = p.y + h <= hole.y || p.y >= hole.y + hole.h
    expect(clear).toBe(true)
    expect(p.y).toBeGreaterThanOrEqual(12)
    expect(p.y + h).toBeLessThanOrEqual(view.h - 12)
    expect(h).toBeGreaterThanOrEqual(160)
  })
})
