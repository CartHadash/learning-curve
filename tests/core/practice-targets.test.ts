import { describe, expect, it } from 'vitest'
import { liveTargets } from '../../src/core/practice/targets'

describe('liveTargets', () => {
  it('starts with the ideas that are still there, and says so when none are', () => {
    const exists = (id: number): boolean => id !== 2
    expect(liveTargets([1, 2, 3], exists)).toEqual([1, 3])
    expect(() => liveTargets([2], exists)).toThrow('Those ideas are no longer in your graph.')
    expect(liveTargets([], exists)).toEqual([])
  })
})
