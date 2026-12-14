import { describe, expect, it } from 'vitest'
import { CURRENT, curveTop, currentFill } from '../../src/renderer/src/sand/curve'

describe('the learning curve (new look, batch 5)', () => {
  it('starts low at the left and ends high at the right, always inside the bar', () => {
    // The first step's slot is tall enough to see (0.3 of the bar), the last nearly full.
    expect(curveTop(0)).toBeCloseTo(0.7, 2)
    expect(curveTop(1)).toBeCloseTo(0.08, 2)
    for (let u = 0; u <= 1; u += 0.05) {
      expect(curveTop(u)).toBeGreaterThan(0)
      expect(curveTop(u)).toBeLessThan(1)
    }
    // Past the ends it holds its end values.
    expect(curveTop(-1)).toBe(curveTop(0))
    expect(curveTop(2)).toBe(curveTop(1))
  })

  it('only ever climbs, fast at first and slower later, as learning does', () => {
    let last = curveTop(0)
    for (let u = 0.05; u <= 1.0001; u += 0.05) {
      const now = curveTop(u)
      expect(now).toBeLessThan(last)
      last = now
    }
    const firstHalf = curveTop(0) - curveTop(0.5)
    const secondHalf = curveTop(0.5) - curveTop(1)
    expect(firstHalf).toBeGreaterThan(2 * secondHalf)
  })

  it('the step he is on fills further with each right answer, and never to the top', () => {
    expect(currentFill()).toBe(CURRENT.base)
    expect(currentFill(0)).toBe(0.4)
    expect(currentFill(1)).toBeCloseTo(0.56)
    expect(currentFill(2)).toBeCloseTo(0.72)
    expect(currentFill(3)).toBe(CURRENT.most)
    expect(currentFill(50)).toBe(CURRENT.most)
    expect(CURRENT.most).toBeLessThan(1)
    expect(currentFill(-2)).toBe(CURRENT.base)
  })
})
