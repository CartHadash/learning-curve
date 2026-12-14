import { describe, expect, it } from 'vitest'
import { nodeProgress } from '../../src/core/engine/node-progress'
import type { Check } from '../../src/core/types'

const c = (over: Partial<Check>): Check => ({
  id: Math.random().toString(),
  sessionId: 's',
  messageSeq: 1,
  kind: 'choice',
  prompt: 'p',
  createdAt: '',
  ...over
})

describe('nodeProgress', () => {
  it('counts answered checks per node, passed = correct; predictions and questions never count', () => {
    const p = nodeProgress([
      c({ nodeId: 'n1', answer: {}, verdict: 'correct' }),
      c({ nodeId: 'n1', answer: {}, verdict: 'incorrect' }),
      c({ nodeId: 'n1', purpose: 'predict', answer: {}, verdict: 'incorrect' }),
      c({ nodeId: 'n2', kind: 'explain', answer: {}, verdict: 'judge' }),
      c({ nodeId: 'n2', kind: 'question', answer: { text: 'x' } }),
      c({ nodeId: 'n2' }), // not answered yet
      c({ nodeId: 'n1', answer: { skipped: true } }),
      c({ answer: {}, verdict: 'correct' }) // probing check, no node
    ])
    expect(p).toEqual({ n1: { passed: 1, answered: 2 }, n2: { passed: 0, answered: 1 } })
  })
})
