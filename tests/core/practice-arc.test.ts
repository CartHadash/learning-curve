import { describe, expect, it } from 'vitest'
import {
  owedRetests,
  practiceHeader,
  practiceStage,
  PRACTICE_TARGET,
  toView
} from '../../src/core/practice/arc'
import type { Problem } from '../../src/core/practice/types'
import type { Session } from '../../src/core/types'

let n = 0
const problem = (o: Partial<Problem> = {}): Problem => ({
  id: `p${++n}`,
  sessionId: 's',
  seq: n,
  messageSeq: n,
  mode: 'recall',
  kind: 'choice',
  prompt: `Problem ${n}`,
  options: ['a', 'b'],
  correctIndex: 0,
  modelSolution: 'Because a.',
  targetIds: [1],
  hints: [],
  createdAt: '',
  ...o
})
const ended = (verdict: Problem['verdict'], o: Partial<Problem> = {}): Problem =>
  problem({ verdict, answer: { choiceIndex: 0 }, endedAt: 'x', ...o })

const session: Session = {
  id: 's',
  title: 'Vectors and planes',
  goal: 'Vectors and planes',
  phase: 'teaching',
  sdkSessionId: null,
  probe: null,
  plan: null,
  currentNodeId: null,
  model: 'sonnet',
  effort: 'medium',
  kind: 'practice',
  targets: [1, 2],
  createdAt: '',
  updatedAt: ''
}

describe('practice arc', () => {
  it('starts with a warm-up, then mixed, then retests, then finishes', () => {
    expect(PRACTICE_TARGET).toBe(8)
    expect(practiceStage([])).toBe('warm-up')
    expect(practiceStage([ended('right')])).toBe('warm-up')
    expect(practiceStage([ended('right'), ended('right')])).toBe('mixed')
    const eight = Array.from({ length: 8 }, () => ended('right'))
    expect(practiceStage(eight)).toBe('finish')
    const miss = [...eight.slice(0, 7), ended('wrong')]
    expect(practiceStage(miss)).toBe('retest')
    expect(practiceStage([...miss, ended('right', { retestOf: miss[7].id })])).toBe('finish')
  })

  it('owes a retest for a miss, a partial and a problem needing a key-step hint, not for a skip', () => {
    const wrong = ended('wrong')
    const partial = ended('partial')
    const hinted = ended('right', { hints: [{ level: 3, text: 'key step' }] })
    const nudged = ended('right', { hints: [{ level: 1, text: 'nudge' }] })
    const skipped = ended('skipped')
    expect(owedRetests([wrong, partial, hinted, nudged, skipped]).map((p) => p.id)).toEqual([
      wrong.id,
      partial.id,
      hinted.id
    ])
  })

  it('a missed retest is not owed again', () => {
    const wrong = ended('wrong')
    const retest = ended('wrong', { retestOf: wrong.id })
    expect(owedRetests([wrong, retest])).toEqual([])
  })

  it('the header names the stage, the targets and what is owed', () => {
    const wrong = ended('wrong', { prompt: 'Find the normal of 2x - y + 3z = 5' })
    const h = practiceHeader(
      session,
      [ended('right'), wrong, problem()],
      [
        { id: 1, text: 'The normal of ax+by+cz=d is (a,b,c)' },
        { id: 2, text: 'Distance is |AP·n|/|n|' }
      ]
    )
    expect(h).toContain('[Practice]')
    expect(h).toContain('Stage: mixed')
    expect(h).toContain('1: The normal of ax+by+cz=d is (a,b,c)')
    expect(h).toContain('(missed): Find the normal of 2x - y + 3z = 5')
    expect(h).toMatch(/last verdict: wrong/i)
  })

  it('toView hides the model solution until the problem ends', () => {
    expect(toView(problem()).modelSolution).toBeUndefined()
    expect(toView(ended('right')).modelSolution).toBe('Because a.')
  })
})

describe('review sessions', () => {
  const review = {
    id: 'r',
    goal: 'Review of 3 fading ideas',
    review: true,
    targets: [4, 5, 6]
  } as Session
  const ended = (o: Partial<Problem> = {}): Problem =>
    problem({ endedAt: 'x', verdict: 'right', ...o })

  it('asks one problem per idea, then finishes; misses are not retested', () => {
    expect(practiceStage([], { targets: 3 })).toBe('review')
    expect(practiceStage([ended(), ended({ verdict: 'wrong' })], { targets: 3 })).toBe('review')
    expect(practiceStage([ended(), ended({ verdict: 'wrong' }), ended()], { targets: 3 })).toBe(
      'finish'
    )
  })

  it('its header says it is a review and lists the ideas in order', () => {
    const h = practiceHeader(
      review,
      [ended()],
      [
        { id: 4, text: 'Idea four' },
        { id: 5, text: 'Idea five' },
        { id: 6, text: 'Idea six' }
      ]
    )
    expect(h.split('\n')[0]).toBe('[Review]')
    expect(h).toContain('Stage: review')
    expect(h).toMatch(/4: Idea four[\s\S]*5: Idea five[\s\S]*6: Idea six/)
    expect(h).toContain('Reviewed so far: 1 of 3')
  })
})
