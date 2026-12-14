import { describe, expect, it } from 'vitest'
import { buildReplay } from '../../src/core/engine/replay'
import type { Check, Message } from '../../src/core/types'

const msg = (seq: number, role: Message['role'], markdown: string): Message => ({
  id: `m${seq}`,
  sessionId: 's',
  seq,
  role,
  markdown,
  createdAt: ''
})

describe('buildReplay', () => {
  it('lays out the transcript in order with checks and answers, then the current input', () => {
    const messages = [
      msg(1, 'learner', 'Distance to a plane'),
      msg(2, 'teacher', 'Let us start with normals.')
    ]
    const checks: Check[] = [
      {
        id: 'c1',
        sessionId: 's',
        messageSeq: 2,
        kind: 'choice',
        prompt: 'Which is normal?',
        options: ['(1,2,3)', '(0,0,0)'],
        correctIndex: 0,
        answer: { choiceIndex: 1, confidence: 90 },
        verdict: 'incorrect',
        createdAt: ''
      }
    ]
    const r = buildReplay(
      messages,
      checks,
      'Question: Which is normal?\nAnswer: (0,0,0)\n\nContinue.'
    )
    expect(r.indexOf('Learner: Distance to a plane')).toBeLessThan(
      r.indexOf('Teacher: Let us start')
    )
    expect(r).toContain('Check (choice): Which is normal?')
    expect(r).toContain('Learner answered: (0,0,0) (incorrect, confidence 90%)')
    expect(r).toMatch(/interrupted/i)
    expect(r.trim().endsWith('Continue.')).toBe(true)
  })

  it('marks an unanswered check as waiting', () => {
    const checks: Check[] = [
      { id: 'c', sessionId: 's', messageSeq: 1, kind: 'explain', prompt: 'Why?', createdAt: '' }
    ]
    expect(buildReplay([msg(1, 'teacher', 'x')], checks, 'now')).toContain('(not answered yet)')
  })
})

describe('buildReplay: phase dividers', () => {
  it('writes a divider as a short phase line, not as a message', () => {
    const t = buildReplay(
      [{ id: 'd', sessionId: 's', seq: 1, role: 'divider', markdown: 'teaching', createdAt: '' }],
      [],
      'next'
    )
    expect(t).toContain('(The lesson moved on to: teaching)')
    expect(t).not.toContain('Note: teaching')
  })
})

describe('buildReplay: predictions and reading thoughts', () => {
  it('marks predictions and keeps the reading thoughts', () => {
    const t = buildReplay(
      [{ id: 'm', sessionId: 's', seq: 1, role: 'teacher', markdown: 'x', createdAt: '' }],
      [
        {
          id: 'c',
          sessionId: 's',
          messageSeq: 1,
          kind: 'choice',
          purpose: 'predict',
          prompt: 'Guess',
          options: ['a', 'b'],
          correctIndex: 0,
          answer: { choiceIndex: 1, readingThinking: 'hmm' },
          verdict: 'incorrect',
          createdAt: ''
        }
      ],
      'next'
    )
    expect(t).toContain('Prediction (choice): Guess')
    expect(t).toContain("Learner's thoughts while reading: hmm")
  })
})
