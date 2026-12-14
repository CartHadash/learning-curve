import { describe, expect, it } from 'vitest'
import { proficiency, type TopicProficiency } from '../../src/core/subjects/proficiency'

const e = (paperGot: number, paperMax: number, right: number, answers: number): TopicProficiency =>
  proficiency({ topicId: 't', paperGot, paperMax, right, answers })

describe('proficiency', () => {
  it('is only "studied" with too little to go on', () => {
    expect(e(0, 0, 0, 0)).toEqual({ topicId: 't', level: 'studied', score: null })
    expect(e(2, 3, 4, 4).level).toBe('studied')
  })
  it('reads the level from answers alone once there are enough', () => {
    expect(e(0, 0, 5, 5).level).toBe('secure')
    expect(e(0, 0, 3, 5).level).toBe('getting')
    expect(e(0, 0, 1, 5).level).toBe('shaky')
  })
  it('lets paper marks weigh three times as much as answers', () => {
    // Papers 40%, answers 100%: (0.4 × 3 + 1) / 4 = 0.55.
    const p = e(4, 10, 10, 10)
    expect(p.score).toBeCloseTo(0.55)
    expect(p.level).toBe('getting')
  })
})
