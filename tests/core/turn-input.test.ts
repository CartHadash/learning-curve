import { describe, expect, it } from 'vitest'
import { formatAnswerTurn, turnHeader } from '../../src/core/engine/turn-input'
import type { Check, Session } from '../../src/core/types'

const base: Check = {
  id: 'c1',
  sessionId: 's1',
  messageSeq: 3,
  kind: 'choice',
  prompt: 'Which vector is normal to the plane 2x - y + 3z = 5?',
  options: ['(2, -1, 3)', '(5, 0, 0)', '(1, 1, 1)'],
  correctIndex: 0,
  createdAt: '2026-11-17T10:00:00Z'
}

describe('formatAnswerTurn', () => {
  it('names the chosen option by its text, with verdict, confidence and thinking', () => {
    const t = formatAnswerTurn(
      base,
      { choiceIndex: 0, confidence: 75, thinking: 'the coefficients' },
      'correct'
    )
    expect(t).toContain('Question: Which vector is normal to the plane 2x - y + 3z = 5?')
    expect(t).toContain('Answer: (2, -1, 3)')
    expect(t).not.toMatch(/Answer: 0\b/)
    expect(t).toContain('Graded: correct')
    expect(t).toContain('Confidence: 75%')
    expect(t).toContain('Thinking: the coefficients')
    expect(t.trim().endsWith('Continue.')).toBe(true)
  })

  it('says "I don\'t know" and leaves out confidence', () => {
    const t = formatAnswerTurn(base, { dontKnow: true }, null)
    expect(t).toContain("Answer: I don't know")
    expect(t).not.toContain('Confidence')
  })

  it('passes LaTeX answers through and asks Claude to judge when not graded', () => {
    const t = formatAnswerTurn(
      { ...base, kind: 'math', options: undefined },
      { latex: '\\frac{1}{2}', confidence: 60 },
      'judge'
    )
    expect(t).toContain('Answer (LaTeX): \\frac{1}{2}')
    expect(t).toContain('Graded: not automatically; judge it yourself')
  })

  it('lists attached photos', () => {
    const t = formatAnswerTurn(
      { ...base, kind: 'explain' },
      { text: 'see working', photoPaths: ['a.jpg', 'b.jpg'], confidence: 50 },
      'judge'
    )
    expect(t).toContain('Photos of working attached: 2')
  })
})

describe('turnHeader', () => {
  const session: Session = {
    id: 's1',
    title: 't',
    goal: 'Distance from a point to a plane',
    phase: 'teaching',
    sdkSessionId: 'x',
    probe: null,
    plan: [
      { id: 'n1', title: 'Normal vectors', dependsOn: [], status: 'done' },
      { id: 'n2', title: 'Projection onto the normal', dependsOn: ['n1'], status: 'current' }
    ],
    currentNodeId: 'n2',
    model: 'sonnet',
    effort: 'high',
    kind: 'lesson',
    targets: [],
    createdAt: '',
    updatedAt: ''
  }
  it('states the phase, goal and current plan node', () => {
    const h = turnHeader(session)
    expect(h).toContain('[Phase: teaching]')
    expect(h).toContain('Goal: Distance from a point to a plane')
    expect(h).toContain('Current plan step: Projection onto the normal (n2)')
  })
  const three = [
    { kind: 'explain' as const, nodeId: 'n1' },
    { kind: 'explain' as const, nodeId: 'n2' },
    { kind: 'explain' as const, nodeId: 'n2' }
  ]
  it('ends with the variety line when teaching and the last three checks match', () => {
    const lines = turnHeader(session, three).split('\n')
    expect(lines.at(-1)).toMatch(/^Your last three checks/)
  })
  it('leaves the header alone outside teaching or without checks', () => {
    expect(turnHeader({ ...session, phase: 'probing' }, three)).not.toContain('Your last three')
    expect(turnHeader(session)).toBe(turnHeader(session, []))
    expect(turnHeader(session)).not.toContain('Your last three')
  })
})

describe('formatAnswerTurn: predictions and reading thoughts', () => {
  it('labels a prediction and passes on what he thought while reading', () => {
    const t = formatAnswerTurn(
      { ...base, purpose: 'predict' },
      { choiceIndex: 1, readingThinking: 'I expected the normal to be in the plane' },
      'incorrect'
    )
    expect(t).toContain('This was a prediction, asked before the explanation')
    expect(t).toContain('While reading: I expected the normal to be in the plane')
  })
})
