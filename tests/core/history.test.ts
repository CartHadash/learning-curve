import { describe, expect, it } from 'vitest'
import { buildHistoryDigest } from '../../src/core/engine/history'
import type { Check, Session } from '../../src/core/types'

const session = (over: Partial<Session>): Session => ({
  id: 's',
  title: 't',
  goal: 'g',
  phase: 'teaching',
  sdkSessionId: null,
  probe: null,
  plan: null,
  currentNodeId: null,
  model: 'sonnet',
  effort: 'high',
  kind: 'lesson',
  targets: [],
  createdAt: '2026-11-10T10:00:00Z',
  updatedAt: '2026-11-10T10:00:00Z',
  ...over
})

const check = (verdict: Check['verdict'], over: Partial<Check> = {}): Check => ({
  id: Math.random().toString(),
  sessionId: 's',
  messageSeq: 1,
  kind: 'choice',
  prompt: 'p',
  createdAt: '',
  answer: {},
  verdict,
  ...over
})

const vectors = session({
  id: 'v',
  goal: 'Vectors in 3D',
  updatedAt: '2026-11-16T09:00:00Z',
  phase: 'done',
  probe: {
    goal: 'Vectors in 3D, IB AA HL',
    strands: [
      {
        name: 'Dot product',
        floor: 'computes it from components',
        ceiling: 'projection',
        misconceptions: ['thinks it is a vector'],
        buildFrom: 'x'
      }
    ]
  },
  plan: [
    { id: 'n1', title: 'A', dependsOn: [], status: 'done' },
    { id: 'n2', title: 'B', dependsOn: ['n1'], status: 'done' }
  ]
})
const ml = session({
  id: 'm',
  goal: 'Basics of machine learning',
  updatedAt: '2026-11-17T09:00:00Z',
  probe: { goal: 'ML basics', strands: [] },
  plan: [
    { id: 'n1', title: 'A', dependsOn: [], status: 'done' },
    { id: 'n2', title: 'B', dependsOn: ['n1'], status: 'current' },
    { id: 'n3', title: 'C', dependsOn: ['n2'], status: 'todo' }
  ]
})

describe('buildHistoryDigest', () => {
  it('summarises earlier lessons newest first, leaving out the current one', () => {
    const t = buildHistoryDigest(
      [
        { session: vectors, checks: [check('correct'), check('incorrect'), check('correct')] },
        { session: ml, checks: [] },
        { session: session({ id: 'now', goal: 'Current goal' }), checks: [] }
      ],
      'now'
    )
    expect(t.indexOf('Basics of machine learning')).toBeLessThan(t.indexOf('Vectors in 3D'))
    expect(t).not.toContain('Current goal')
    expect(t).toContain('16 Nov 2026')
    expect(t).toContain('finished')
    expect(t).toContain('1 of 3 steps done')
    expect(t).toContain('Dot product: solid on computes it from components; shaky at projection')
    expect(t).toContain('thinks it is a vector')
    expect(t).toContain('2 of 3 checks right')
  })

  it('leaves out lessons that never got past their first question, and predictions in the score', () => {
    const t = buildHistoryDigest(
      [
        { session: session({ id: 'x', goal: 'Never probed' }), checks: [] },
        { session: vectors, checks: [check('incorrect', { purpose: 'predict' }), check('correct')] }
      ],
      'now'
    )
    expect(t).not.toContain('Never probed')
    expect(t).toContain('1 of 1 check right')
  })

  it('returns an empty string when there is nothing earlier, and stays within its size limit', () => {
    expect(buildHistoryDigest([], 'now')).toBe('')
    const many = Array.from({ length: 40 }, (_, i) => ({
      session: { ...vectors, id: `v${i}`, goal: `Lesson ${i} ${'x'.repeat(200)}` },
      checks: []
    }))
    expect(buildHistoryDigest(many, 'now').length).toBeLessThanOrEqual(3000)
  })
})
