import { describe, expect, it } from 'vitest'
import {
  lostTopics,
  markingTotals,
  topicTotals,
  unmarkedParts,
  validateAward
} from '../../src/core/papers/marking'
import type { PaperQuestion, PartMark } from '../../src/core/papers/types'

const qs: PaperQuestion[] = [
  {
    id: 'q1',
    paperId: 'p',
    position: 1,
    topic: 'Vectors',
    pastQuestionId: null,
    source: null,
    parts: [
      { label: 'a', prompt: '', marks: 2, kind: 'math', scheme: [] },
      { label: 'b', prompt: '', marks: 5, kind: 'math', scheme: [] }
    ]
  },
  {
    id: 'q2',
    paperId: 'p',
    position: 2,
    topic: 'Calculus',
    pastQuestionId: 4,
    source: 'x',
    parts: [{ label: 'a', prompt: '', marks: 6, kind: 'explain', scheme: [] }]
  }
]
const mark = (
  questionId: string,
  label: string,
  awarded: number,
  lost: string | null = null
): PartMark => ({ questionId, label, awarded, codes: [], comment: '', lost })

describe('marking', () => {
  it('refuses more marks than a part carries, or a part not on the paper', () => {
    expect(
      validateAward({ questionId: 'q1', label: 'a', awarded: 3, codes: [], comment: '' }, qs).ok
    ).toBe(false)
    expect(
      validateAward({ questionId: 'q1', label: 'c', awarded: 1, codes: [], comment: '' }, qs).ok
    ).toBe(false)
    expect(
      validateAward(
        { questionId: 'q1', label: 'a', awarded: 2, codes: ['A2'], comment: 'Right.' },
        qs
      ).ok
    ).toBe(true)
  })

  it('validateAward needs a pattern when marks are lost and refuses unknown topics', () => {
    const lost = { questionId: 'q1', label: 'a', awarded: 1, codes: [], comment: '' }
    const noPattern = validateAward(lost, qs)
    expect(noPattern.ok).toBe(false)
    if (!noPattern.ok) expect(noPattern.error).toMatch(/mistake pattern/)
    expect(validateAward({ ...lost, pattern: 'rounding' }, qs).ok).toBe(true)
    const topics = new Set(['g_plane'])
    expect(validateAward({ ...lost, pattern: 'sign', topicId: 'g_plane' }, qs, topics).ok).toBe(
      true
    )
    const bad = validateAward({ ...lost, pattern: 'sign', topicId: 'zz' }, qs, topics)
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).toContain('Unknown topic id: zz')
  })

  it('lists the parts still unmarked', () => {
    expect(unmarkedParts(qs, [mark('q1', 'a', 2)])).toEqual(['1(b)', '2'])
    expect(unmarkedParts(qs, [mark('q1', 'a', 2), mark('q1', 'b', 3), mark('q2', 'a', 6)])).toEqual(
      []
    )
  })

  it('totals marks and finds the topics where marks were lost', () => {
    const marks = [mark('q1', 'a', 2), mark('q1', 'b', 3, 'Sign slip'), mark('q2', 'a', 6)]
    expect(markingTotals(qs, marks)).toEqual({ awarded: 11, marks: 13 })
    expect(lostTopics(qs, marks)).toEqual(['Vectors'])
  })

  it('totals marks per topic in paper order', () => {
    const marks = [mark('q1', 'a', 2), mark('q1', 'b', 3), mark('q2', 'a', 4)]
    expect(topicTotals(qs, marks)).toEqual([
      { topic: 'Vectors', awarded: 5, marks: 7 },
      { topic: 'Calculus', awarded: 4, marks: 6 }
    ])
  })
})
