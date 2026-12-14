import { describe, expect, it } from 'vitest'
import { fitY, sampleCurve, ticks } from '../../src/core/plot/sample'

const view = { x: [-5, 5] as [number, number], y: [-5, 5] as [number, number] }

/** True when some segment jumps across the view's height between two neighbouring points. */
const jumps = (segs: Array<Array<[number, number]>>): boolean =>
  segs.some((s) => s.some((p, i) => i > 0 && Math.abs(p[1] - s[i - 1][1]) > 10))

describe('sampleCurve', () => {
  it('breaks at an asymptote instead of drawing a vertical line', () => {
    const segs = sampleCurve((x) => 1 / x, view, 200)
    expect(segs.length).toBe(2)
    expect(jumps(segs)).toBe(false)
    expect(segs[0].every(([x]) => x < 0)).toBe(true)
    expect(segs[1].every(([x]) => x > 0)).toBe(true)
  })

  it('tan x is drawn in pieces, one per branch', () => {
    const segs = sampleCurve(Math.tan, view, 400)
    expect(segs.length).toBeGreaterThanOrEqual(3)
    expect(jumps(segs)).toBe(false)
  })

  it('still breaks at asymptotes when zoomed out, with few samples per unit', () => {
    // Coarse sampling puts the two sides of an asymptote only a few view-heights apart.
    const wide = { x: [-25, 25] as [number, number], y: [-25, 25] as [number, number] }
    const recip = sampleCurve((x) => 1 / x, wide, 100)
    expect(recip.length).toBe(2)
    const tan = sampleCurve(Math.tan, { x: [-10, 10], y: [-50, 50] }, 200)
    // No piece of tan x may jump from one side of the axis to the other in one step.
    const crossJump = tan.some((s) =>
      s.some(
        (p, i) =>
          i > 0 && Math.sign(p[1]) !== Math.sign(s[i - 1][1]) && Math.abs(p[1] - s[i - 1][1]) > 20
      )
    )
    expect(crossJump).toBe(false)
    expect(sampleCurve((x) => x / (x - 2), wide, 100).length).toBe(2)
    // A steep but continuous line is not broken.
    expect(sampleCurve((x) => 30 * x, view, 50).length).toBe(1)
  })

  it('a gap where the function is undefined ends the line', () => {
    const segs = sampleCurve((x) => (x < 0 ? NaN : Math.sqrt(x)), view, 200)
    expect(segs.length).toBe(1)
    expect(segs[0][0][0]).toBeGreaterThanOrEqual(0)
  })

  it('nothing to draw gives nothing, and huge values are kept to a sane band', () => {
    expect(sampleCurve(() => NaN, view, 100)).toEqual([])
    const segs = sampleCurve((x) => x ** 9, view, 100)
    const ys = segs.flat().map(([, y]) => y)
    expect(Math.max(...ys)).toBeLessThanOrEqual(15)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(-15)
  })
})

describe('ticks', () => {
  it('picks round numbers, about eight of them', () => {
    const t = ticks(0, 10)
    expect(t.length).toBeGreaterThanOrEqual(5)
    expect(t.length).toBeLessThanOrEqual(12)
    expect(t[0]).toBe(0)
    expect(t.at(-1)).toBe(10)
    const step = t[1] - t[0]
    expect([1, 2, 2.5, 5]).toContain(step)
  })

  it('stays readable when zoomed far in or out', () => {
    for (const [a, b] of [
      [-1e-6, 1e-6],
      [0, 1e5],
      [-3.3, 7.9]
    ]) {
      const t = ticks(a, b)
      expect(t.length).toBeGreaterThanOrEqual(3)
      expect(t.length).toBeLessThanOrEqual(12)
      expect(t.every((v) => v >= a - 1e-12 && v <= b + 1e-12)).toBe(true)
    }
  })
})

describe('ticks never hang', () => {
  it('returns quickly for a tiny span far from zero', () => {
    const t = ticks(1e9, 1e9 + 1e-6)
    expect(t.length).toBeLessThanOrEqual(12)
    expect(ticks(1e16, 1e16 + 100).length).toBeLessThanOrEqual(12)
  })
})

describe('fitY', () => {
  it('frames the curves, ignoring their wildest values', () => {
    const [lo, hi] = fitY([(x) => x * x], [-3, 3])
    expect(lo).toBeLessThanOrEqual(0)
    expect(hi).toBeGreaterThanOrEqual(8)
    expect(hi).toBeLessThan(15)
    const [a, b] = fitY([(x) => 1 / x], [-5, 5])
    expect(b - a).toBeLessThan(100)
  })

  it('keeps where a curve starts in view, and the x-axis when it is close', () => {
    const [lo, hi] = fitY([Math.sqrt], [0, 4])
    expect(lo).toBeLessThanOrEqual(0)
    expect(hi).toBeGreaterThanOrEqual(2)
    const [a] = fitY([Math.sqrt], [-10, 10])
    expect(a).toBeLessThanOrEqual(0)
  })

  it('falls back to [-10, 10] when nothing is defined, and never collapses', () => {
    expect(fitY([() => NaN], [-5, 5])).toEqual([-10, 10])
    const [a, b] = fitY([() => 3], [-5, 5])
    expect(b - a).toBeGreaterThan(0)
    expect(a).toBeLessThan(3)
    expect(b).toBeGreaterThan(3)
  })
})
