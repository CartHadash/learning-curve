import { describe, expect, it } from 'vitest'
import { formatAnswerTurn } from '../../src/core/engine/turn-input'
import { cleanAnswer } from '../../src/core/engine/clean-answer'
import type { Check } from '../../src/core/types'

describe('Just tell me', () => {
  const check: Check = {
    id: 'c1',
    sessionId: 's',
    messageSeq: 2,
    kind: 'explain',
    prompt: 'Why does transform keep every row?',
    createdAt: ''
  }
  it('is kept from the window and tells the teacher to explain this one directly', () => {
    expect(cleanAnswer({ dontKnow: true, justTell: true })).toEqual({
      dontKnow: true,
      justTell: true
    })
    const t = formatAnswerTurn(check, { dontKnow: true, justTell: true }, null)
    expect(t).toMatch(/just tell/i)
    expect(t).toMatch(/explain it directly/i)
  })
})
