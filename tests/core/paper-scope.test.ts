import { describe, expect, it } from 'vitest'
import { suggestScope, weakTopics, type ScopeEvidence } from '../../src/core/papers/scope'

const base: ScopeEvidence = {
  today: '2026-12-15',
  examDate: '',
  deadlines: [],
  topics: [
    { id: 'v', name: 'Vectors', level: 'shaky', score: 0.4 },
    { id: 'p', name: 'Probability', level: 'shaky', score: 0.2 },
    { id: 'c', name: 'Calculus', level: 'getting', score: 0.6 },
    { id: 'f', name: 'Functions', level: 'secure', score: 0.9 }
  ],
  mistakeTopics: [],
  fading: 0
}

describe('suggestScope', () => {
  it('a test in the next two weeks suggests a full mock, naming it', () => {
    const s = suggestScope({
      ...base,
      deadlines: [
        { title: 'Essay draft', due: '2026-12-16' },
        { title: 'Unit test', due: '2026-12-20' }
      ]
    })
    expect(s).toEqual({
      scope: 'full',
      topics: [],
      reason: { kind: 'test', title: 'Unit test', days: 5 }
    })
  })

  it('the finals within a month suggest a full mock', () => {
    expect(suggestScope({ ...base, examDate: '2027-01-10' }).reason).toEqual({
      kind: 'finals',
      days: 26
    })
    expect(suggestScope({ ...base, examDate: '2027-05-01' }).scope).toBe('weak')
  })

  it('two or more weak topics suggest weak spots, weakest first', () => {
    expect(suggestScope(base)).toEqual({
      scope: 'weak',
      topics: ['Probability', 'Vectors'],
      reason: { kind: 'weak', topics: ['Probability', 'Vectors'] }
    })
  })

  it('recurring mistakes add a topic that is not yet secure', () => {
    expect(weakTopics({ ...base, mistakeTopics: ['c', 'f'] })).toEqual([
      'Probability',
      'Vectors',
      'Calculus'
    ])
  })

  it('one weak topic suggests that topic, saying when mistakes keep coming back there', () => {
    const one = { ...base, topics: base.topics.filter((t) => t.id !== 'p') }
    expect(suggestScope({ ...one, mistakeTopics: ['v'] })).toEqual({
      scope: 'topic',
      topics: ['Vectors'],
      reason: { kind: 'one', topic: 'Vectors', mistakes: true }
    })
  })

  it('with nothing weak, fading ideas or a fresh picture suggest a full mock', () => {
    const fine = { ...base, topics: [] }
    expect(suggestScope({ ...fine, fading: 4 }).reason).toEqual({ kind: 'fading', count: 4 })
    expect(suggestScope(fine).reason).toEqual({ kind: 'fresh' })
  })
})
