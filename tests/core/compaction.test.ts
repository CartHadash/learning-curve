import { describe, expect, it } from 'vitest'
import {
  COMPACT_AT,
  KEEP_VERBATIM,
  notesUpTo,
  shouldCompact
} from '../../src/core/engine/compaction'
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
  it('compacts early, at a step boundary, once the lesson is past 30,000 tokens', () => {
    expect(COMPACT_AT).toBe(30_000)
    expect(shouldCompact(s(31_000), true)).toBe(true)
    expect(shouldCompact(s(31_000), false)).toBe(false)
    expect(shouldCompact(s(29_000), true)).toBe(false)
  })

  it('compacts mid-step only when memory is over 85% full', () => {
    expect(shouldCompact(s(171_000), false)).toBe(true)
    expect(shouldCompact(s(169_000), false)).toBe(false)
    expect(shouldCompact(s(null), true)).toBe(false)
    expect(shouldCompact(s(61_000, null), true)).toBe(true)
  })

  it('counts only the conversation, not the instructions and tools it started with', () => {
    const base = { contextTokens: 45_000, contextBase: 17_000, contextWindow: 200_000 }
    expect(shouldCompact(base, true)).toBe(false)
    expect(shouldCompact({ ...base, contextTokens: 47_500 }, true)).toBe(true)
    // Not at a step's end it waits, until memory is over 85% full whatever the start was.
    expect(shouldCompact({ ...base, contextTokens: 47_500 }, false)).toBe(false)
    expect(shouldCompact({ ...base, contextTokens: 171_000 }, false)).toBe(true)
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

describe('notesUpTo: the last messages stay word for word (token fix 2026-12-15)', () => {
  it('cuts just before the last four messages between him and the tutor', () => {
    expect(KEEP_VERBATIM).toBe(4)
    const said = [1, 2, 3, 4, 5, 6, 7].map((seq) => msg(seq, seq % 2 ? 'learner' : 'teacher', 'x'))
    expect(notesUpTo(said)).toBe(3)
  })

  it('does not count notes and dividers, and keeps everything in a short lesson', () => {
    const mixed = [
      msg(1, 'learner', 'a'),
      msg(2, 'teacher', 'b'),
      msg(3, 'divider', 'teaching'),
      msg(4, 'teacher', 'c'),
      msg(5, 'note', 'n'),
      msg(6, 'learner', 'd'),
      msg(7, 'teacher', 'e')
    ]
    expect(notesUpTo(mixed)).toBe(1)
    expect(notesUpTo(mixed.slice(0, 3))).toBe(0)
  })
})

describe('buildReplay with notes keeps every check result exactly (token fix 2026-12-15)', () => {
  const check = (seq: number, over: Partial<Check>): Check => ({
    id: `c${seq}`,
    sessionId: 's',
    messageSeq: seq,
    kind: 'choice',
    prompt: 'Which vector is normal to the plane?',
    options: ['a', 'b'],
    createdAt: '',
    ...over
  })
  it('lists the answers the notes stand in for, with step, verdict and confidence', () => {
    const r = buildReplay(
      [msg(2, 'teacher', 'Q'), msg(6, 'teacher', 'Recent explanation.')],
      [
        check(2, { answer: { choiceIndex: 1, confidence: 70 }, verdict: 'incorrect' }),
        check(4, {
          nodeId: 'n1',
          kind: 'explain',
          prompt: 'Why does the dot product vanish here?',
          answer: { text: 'because', confidence: 40 },
          verdict: 'judge'
        }),
        check(5, { nodeId: 'n2', answer: { dontKnow: true }, verdict: 'incorrect' }),
        check(6, { nodeId: 'n2', answer: { choiceIndex: 0 }, verdict: 'correct' })
      ],
      'Answer: x',
      [],
      { text: 'Notes.', upToSeq: 5 }
    )
    expect(r).toContain('- probe · choice · incorrect · 70% · Which vector is normal to the plane?')
    expect(r).toContain(
      '- n1 · explain · open answer · 40% · Why does the dot product vanish here?'
    )
    expect(r).toContain("- n2 · choice · didn't know · - · Which vector")
    // A check after the cut is in the transcript itself, with its full answer.
    expect(r).toContain('Teacher: Recent explanation.')
    expect(r.match(/· correct ·/g)).toBeNull()
    expect(r).toContain('Learner answered: a (correct)')
  })
})
