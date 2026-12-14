import { describe, expect, it } from 'vitest'
import { MessageQueue, formatMessageTurn } from '../../src/core/engine/message-queue'
import type { Check } from '../../src/core/types'

describe('MessageQueue', () => {
  it('keeps messages per lesson, in order, and drains them as one block', () => {
    const q = new MessageQueue()
    q.enqueue('s1', 'first')
    q.enqueue('s2', 'other lesson')
    q.enqueue('s1', '  second  ')
    expect(q.list('s1')).toEqual(['first', 'second'])
    expect(q.drain('s1')).toBe('first\n\nsecond')
    expect(q.list('s1')).toEqual([])
    expect(q.drain('s1')).toBeNull()
    expect(q.list('s2')).toEqual(['other lesson'])
  })

  it('ignores blank messages', () => {
    const q = new MessageQueue()
    q.enqueue('s1', '   ')
    expect(q.drain('s1')).toBeNull()
  })
})

const check: Check = {
  id: 'c1',
  sessionId: 's1',
  messageSeq: 2,
  kind: 'choice',
  prompt: 'Which vector is normal?',
  options: ['a', 'b'],
  correctIndex: 0,
  createdAt: '2026-11-17T10:00:00Z'
}

describe('formatMessageTurn', () => {
  it('passes his words on as a message, not an answer', () => {
    const t = formatMessageTurn('Can we use more diagrams?', null)
    expect(t).toContain('Message from the learner:\nCan we use more diagrams?')
    expect(t).not.toContain('Question:')
    expect(t.trim().endsWith('Respond to it, then carry on with the lesson.')).toBe(true)
  })

  it('says which question he set aside when one was waiting', () => {
    const t = formatMessageTurn('This question does not load', check)
    expect(t).toContain('He set aside the question "Which vector is normal?" without answering')
    expect(t).toContain('This question does not load')
  })
})

describe('formatMessageTurn with photos', () => {
  it('tells the tutor how many photos came with the message', () => {
    const text = formatMessageTurn('', null, 2)
    expect(text).toContain('(no words, only photos)')
    expect(text).toContain('He attached 2 photos')
    expect(formatMessageTurn('hi', null)).not.toContain('attached')
  })
})
