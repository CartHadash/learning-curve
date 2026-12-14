import { describe, expect, it } from 'vitest'
import { COMPACT_AT, shouldCompact } from '../../src/core/engine/compaction'
import { buildReplay } from '../../src/core/engine/replay'
import type { Check, Message } from '../../src/core/types'

describe('shouldCompact', () => {
  const s = (
    tokens: number | null,
    window: number | null = 200_000
  ): { contextTokens: number | null; contextWindow: number | null } => ({
    contextTokens: tokens,
    contextWindow: window
  })
  it('compacts early, at a step boundary, once the lesson is past 60,000 tokens', () => {
    expect(COMPACT_AT).toBe(60_000)
    expect(shouldCompact(s(61_000), true)).toBe(true)
    expect(shouldCompact(s(61_000), false)).toBe(false)
    expect(shouldCompact(s(40_000), true)).toBe(false)
  })

  it('compacts mid-step only when memory is over 85% full', () => {
    expect(shouldCompact(s(171_000), false)).toBe(true)
    expect(shouldCompact(s(169_000), false)).toBe(false)
    expect(shouldCompact(s(null), true)).toBe(false)
    expect(shouldCompact(s(61_000, null), true)).toBe(true)
  })
})

const msg = (seq: number, role: Message['role'], markdown: string): Message => ({
  id: `m${seq}`,
  sessionId: 's',
  seq,
  role,
  markdown,
  createdAt: ''
})

describe('buildReplay with lesson notes', () => {
  const messages = [
    msg(1, 'learner', 'Numpy and pandas'),
    msg(2, 'teacher', 'Old explanation of axis=0.'),
    msg(3, 'teacher', 'Now groupby: agg vs transform.')
  ]
  const checks: Check[] = [
    {
      id: 'c1',
      sessionId: 's',
      messageSeq: 3,
      kind: 'code',
      prompt: 'Add the column.',
      answer: { code: 'df["x"] = 1', language: 'python', run: null },
      createdAt: ''
    }
  ]

  it('starts from the notes and keeps only what came after them, then his latest answer', () => {
    const r = buildReplay(messages, checks, 'Answer: transform', [], {
      text: 'He knows axis=0 and boolean masks; mixes up agg and transform.',
      upToSeq: 2
    })
    expect(r).toMatch(/notes/i)
    expect(r).toContain('mixes up agg and transform')
    expect(r).not.toContain('Old explanation of axis=0.')
    expect(r).toContain('Now groupby: agg vs transform.')
    expect(r).toContain('df["x"] = 1')
    expect(r.trim().endsWith('Answer: transform')).toBe(true)
  })
})

describe('buildReplay with notes keeps the plan (review: Critical 1)', () => {
  it('lists every plan step with its id and status, so set_current_node still works', () => {
    const r = buildReplay([msg(3, 'teacher', 'Now groupby.')], [], 'Answer: x', [], {
      text: 'Notes on him.',
      upToSeq: 2,
      plan: [
        { id: 'n1', title: 'Arrays', dependsOn: [], status: 'done' },
        { id: 'n2', title: 'groupby', dependsOn: ['n1'], status: 'current' },
        { id: 'n3', title: 'merge', dependsOn: ['n2'], status: 'todo' }
      ]
    })
    expect(r).toContain('n1 · Arrays · done')
    expect(r).toContain('n2 · groupby · current')
    expect(r).toContain('n3 · merge · todo')
  })

  it('shows a trace answer in the transcript instead of "(empty)"', () => {
    const checks: Check[] = [
      {
        id: 'c1',
        sessionId: 's',
        messageSeq: 3,
        kind: 'trace',
        prompt: 'Trace it.',
        answer: { trace: { rows: [['1', '0', '']] } },
        createdAt: ''
      }
    ]
    const r = buildReplay([msg(3, 'teacher', 'T')], checks, 'x')
    expect(r).not.toContain('(empty)')
    expect(r).toContain('1 | 0')
  })
})
