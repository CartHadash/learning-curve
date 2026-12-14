import { describe, expect, it } from 'vitest'
import { TOPICS, TOPIC_WEIGHT, weightedOrder } from '../../src/core/home/topics'

/** A small seeded generator, so the counts below are the same on every run. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

describe('weightedOrder', () => {
  it('keeps every item exactly once', () => {
    const items = ['a', 'b', 'c', 'd']
    expect([...weightedOrder(items, () => 1, seeded(1))].sort()).toEqual(items)
  })

  it('puts heavier items first more often, in proportion', () => {
    const rand = seeded(7)
    let heavyFirst = 0
    for (let i = 0; i < 4000; i++) {
      const [first] = weightedOrder(['light', 'heavy'], (x) => (x === 'heavy' ? 3 : 1), rand)
      if (first === 'heavy') heavyFirst++
    }
    // A weight of 3 against 1 comes first about three times in four.
    expect(heavyFirst / 4000).toBeGreaterThan(0.7)
    expect(heavyFirst / 4000).toBeLessThan(0.8)
  })
})

describe('TOPIC_WEIGHT', () => {
  it('leans towards maths, computing and technology over history and languages', () => {
    for (const t of ['maths', 'computing', 'technology'] as const) {
      expect(TOPIC_WEIGHT[t]).toBeGreaterThan(TOPIC_WEIGHT.history)
      expect(TOPIC_WEIGHT[t]).toBeGreaterThan(TOPIC_WEIGHT.languages)
    }
  })

  it('gives every topic a weight above zero, so none disappears', () => {
    for (const t of TOPICS) expect(TOPIC_WEIGHT[t]).toBeGreaterThan(0)
  })
})
