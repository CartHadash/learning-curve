import { describe, expect, it } from 'vitest'
import { AREA_PALETTE, areaKey, cleanTag, nextColour } from '../../src/core/graph/areas'

describe('areas', () => {
  it('matches names ignoring case, spacing and "&" for "and"', () => {
    expect(areaKey('Data & AI')).toBe(areaKey(' data and ai '))
    expect(areaKey('Programming')).not.toBe(areaKey('Mathematics'))
  })

  it('gives a new area the least used colour, lowest first', () => {
    expect(nextColour([])).toBe(0)
    expect(nextColour([0, 0, 1])).toBe(2)
    expect(nextColour(AREA_PALETTE.map((_, i) => i))).toBe(0)
  })

  it('cleans tags: lower case, trimmed, at most 30 characters, null when empty', () => {
    expect(cleanTag('  NumPy ')).toBe('numpy')
    expect(cleanTag('')).toBeNull()
    expect(cleanTag(undefined)).toBeNull()
    expect(cleanTag('x'.repeat(40))).toHaveLength(30)
  })
})
