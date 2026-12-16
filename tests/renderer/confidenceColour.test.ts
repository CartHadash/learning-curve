import { describe, expect, it } from 'vitest'
import { confidenceColour } from '../../src/renderer/src/components/confidenceColour'

describe('confidenceColour: red at 0, amber halfway, green at 100', () => {
  it('is the plain token at each end and in the middle', () => {
    expect(confidenceColour(0)).toBe('var(--conf-low)')
    expect(confidenceColour(0.5)).toBe('var(--conf-mid)')
    expect(confidenceColour(1)).toBe('var(--conf-high)')
  })

  it('mixes red into amber below the middle, in oklch', () => {
    expect(confidenceColour(0.25)).toBe('color-mix(in oklch, var(--conf-low), var(--conf-mid) 50%)')
    expect(confidenceColour(0.1)).toBe('color-mix(in oklch, var(--conf-low), var(--conf-mid) 20%)')
  })

  it('mixes amber into green above the middle', () => {
    expect(confidenceColour(0.7)).toBe('color-mix(in oklch, var(--conf-mid), var(--conf-high) 40%)')
    expect(confidenceColour(0.9)).toBe('color-mix(in oklch, var(--conf-mid), var(--conf-high) 80%)')
  })

  it('moves smoothly: each step along the bar shifts the mix a little, never back', () => {
    // Where a colour sits from red (0) through amber (100) to green (200).
    const end = { 'var(--conf-low)': 0, 'var(--conf-mid)': 100, 'var(--conf-high)': 200 }
    const place = (c: string): number => {
      const m = /^color-mix\(in oklch, (var\(--[\w-]+\)), var\(--[\w-]+\) ([\d.]+)%\)$/.exec(c)
      return m ? end[m[1] as keyof typeof end] + Number(m[2]) : end[c as keyof typeof end]
    }
    const shares = Array.from({ length: 101 }, (_, i) => place(confidenceColour(i / 100)))
    expect([shares[0], shares[50], shares[100]]).toEqual([0, 100, 200])
    for (let i = 1; i < shares.length; i++) {
      expect(shares[i]).toBeGreaterThan(shares[i - 1])
      expect(shares[i] - shares[i - 1]).toBeLessThanOrEqual(2.01)
    }
  })

  it('stays on the bar for values past its ends or not numbers', () => {
    expect(confidenceColour(-1)).toBe('var(--conf-low)')
    expect(confidenceColour(3)).toBe('var(--conf-high)')
    expect(confidenceColour(Number.NaN)).toBe('var(--conf-low)')
  })
})
