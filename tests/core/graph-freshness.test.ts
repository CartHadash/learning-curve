import { describe, expect, it } from 'vitest'
import { glowFreshness, ideaLook, ideaStrength } from '../../src/core/graph/freshness'
import { addDays } from '../../src/core/review/schedule'

const today = '2026-12-04'

describe('glowFreshness', () => {
  it('is full within two days', () => {
    expect(glowFreshness(today, today)).toBe(1)
    expect(glowFreshness('2026-12-03', today)).toBe(1)
    expect(glowFreshness('2026-12-02', today)).toBe(1)
  })

  it('is 0.4 at fourteen days or more, and when never active', () => {
    expect(glowFreshness(addDays(today, -14), today)).toBeCloseTo(0.4)
    expect(glowFreshness(addDays(today, -30), today)).toBeCloseTo(0.4)
    expect(glowFreshness(null, today)).toBeCloseTo(0.4)
  })

  it('never brightens as days pass', () => {
    let last = 1
    for (let d = 0; d <= 20; d++) {
      const f = glowFreshness(addDays(today, -d), today)
      expect(f).toBeLessThanOrEqual(last)
      expect(f).toBeGreaterThanOrEqual(0.4)
      last = f
    }
  })
})

describe('ideaStrength', () => {
  it('is strong when its review is more than three days away', () => {
    expect(ideaStrength({ due: '2026-12-08' }, today)).toBe('strong')
  })

  it('is neutral when its review is close', () => {
    expect(ideaStrength({ due: '2026-12-06' }, today)).toBe('neutral')
    expect(ideaStrength({ due: '2026-12-07' }, today)).toBe('neutral')
  })

  it('is fading when fading, and neutral with no review day', () => {
    expect(ideaStrength({ fading: true, due: '2026-12-01' }, today)).toBe('fading')
    expect(ideaStrength({}, today)).toBe('neutral')
  })
})

describe('ideaLook (new look, batch 6)', () => {
  it('known well when its review is more than three days away', () => {
    expect(ideaLook({ due: '2026-12-08' }, today)).toBe('known')
  })

  it('learned when its review is close, when it is only just due, and with no review day', () => {
    expect(ideaLook({ due: '2026-12-06' }, today)).toBe('learned')
    expect(ideaLook({ fading: true, dim: false, due: '2026-12-01' }, today)).toBe('learned')
    expect(ideaLook({}, today)).toBe('learned')
  })

  it('fading only when clearly overdue: the ideas that were drawn faint before', () => {
    expect(ideaLook({ fading: true, dim: true, due: '2026-11-01' }, today)).toBe('fading')
    // Clearly overdue wins over a review day that looks far off.
    expect(ideaLook({ dim: true, due: '2026-12-30' }, today)).toBe('fading')
  })
})
