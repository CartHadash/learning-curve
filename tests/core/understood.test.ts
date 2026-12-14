import { describe, expect, it } from 'vitest'
import { understood } from '../../src/core/marks/understood'
import type { Answer, Check, Verdict } from '../../src/core/types'

let n = 0
const check = (
  verdict: Verdict | null,
  answer: Answer | undefined,
  extra: Partial<Check> = {}
): Check =>
  ({
    id: `c${++n}`,
    sessionId: 's',
    messageSeq: n,
    kind: 'choice',
    prompt: 'Q',
    createdAt: `2026-11-18T10:00:${String(n).padStart(2, '0')}Z`,
    verdict: verdict ?? undefined,
    answer,
    ...extra
  }) as Check

const right = (confidence: number): Check => check('correct', { choiceIndex: 0, confidence })

describe('understood', () => {
  it('needs the last three answered checks right at 70% or more', () => {
    expect(understood([right(80), right(90), right(70)])).toBe(true)
    expect(understood([right(80), right(60), right(90)])).toBe(false)
    expect(understood([right(80), right(90)])).toBe(false)
    expect(
      understood([
        right(80),
        right(90),
        right(80),
        check('incorrect', { choiceIndex: 1, confidence: 90 })
      ])
    ).toBe(false)
    // An old miss before the last three doesn't count.
    expect(
      understood([check('incorrect', { choiceIndex: 1 }), right(80), right(80), right(80)])
    ).toBe(true)
  })

  it('ignores predictions, skipped and unanswered checks; "I don\'t know" is not confident', () => {
    expect(
      understood([
        right(80),
        right(80),
        check('incorrect', { choiceIndex: 1, confidence: 90 }, { purpose: 'predict' }),
        check(null, { text: 'later', skipped: true }),
        check(null, undefined),
        right(85)
      ])
    ).toBe(true)
    expect(understood([right(80), right(80), check('correct', { dontKnow: true })])).toBe(false)
    expect(understood([right(80), right(80), check('correct', { choiceIndex: 0 })])).toBe(false)
  })
})
