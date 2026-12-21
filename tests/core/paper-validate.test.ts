import { describe, expect, it } from 'vitest'
import { targetMarks, validatePaperCall, type PaperContext } from '../../src/core/papers/validate'
import type { PastQuestion } from '../../src/core/papers/types'

const part = (
  marks: number,
  scheme = [
    { code: 'M', marks: 1, text: 'method' },
    { code: 'A', marks: marks - 1, text: 'answer' }
  ]
): Record<string, unknown> => ({
  label: 'a',
  prompt: 'Find the normal.',
  marks,
  kind: 'math',
  scheme
})
const banked: PastQuestion = {
  id: 7,
  pastPaperId: 1,
  number: '3',
  pages: [2, 2],
  topic: 'Vectors',
  commandTerms: [],
  marks: 6,
  text: 'Q3',
  parts: [],
  schemeSource: null,
  needsCheck: false,
  doneAt: null,
  score: null,
  sourceKey: null,
  session: null,
  level: null,
  schemePages: null,
  useCount: 0,
  lastUsedAt: null,
  retype: null,
  showAs: null,
  hasFigure: false,
  crop: null
}
const ctx = (o: Partial<PaperContext> = {}): PaperContext => ({
  topics: ['Vectors'],
  bank: new Map([[7, banked]]),
  used: new Set(),
  allowReuse: true,
  marksSoFar: 0,
  targetMarks: 30,
  ...o
})

describe('validatePaperCall', () => {
  it("refuses a part whose scheme marks don't add up", () => {
    const bad = { topic: 'Vectors', parts: [part(4, [{ code: 'A', marks: 2, text: 'x' }])] }
    expect(validatePaperCall('add_question', bad, ctx()).ok).toBe(false)
    const ag = {
      topic: 'Vectors',
      parts: [
        part(3, [
          { code: 'M', marks: 3, text: 'x' },
          { code: 'AG', marks: 0, text: 'given' }
        ])
      ]
    }
    expect(validatePaperCall('add_question', ag, ctx()).ok).toBe(true)
  })

  it('refuses a topic he did not ask for', () => {
    expect(
      validatePaperCall('add_question', { topic: 'Statistics', parts: [part(4)] }, ctx()).ok
    ).toBe(false)
  })

  it('refuses a reused question he has done or that is not in the bank', () => {
    expect(validatePaperCall('add_question', { reuse: 9, parts: [part(6)] }, ctx()).ok).toBe(false)
    expect(
      validatePaperCall('add_question', { reuse: 7, parts: [part(6)] }, ctx({ used: new Set([7]) }))
        .ok
    ).toBe(false)
    expect(
      validatePaperCall('add_question', { reuse: 7, parts: [part(6)] }, ctx({ allowReuse: false }))
        .ok
    ).toBe(false)
  })

  it('a reused question without a scheme needs one, with the same total marks', () => {
    expect(validatePaperCall('add_question', { reuse: 7 }, ctx()).ok).toBe(false)
    expect(validatePaperCall('add_question', { reuse: 7, parts: [part(5)] }, ctx()).ok).toBe(false)
    expect(validatePaperCall('add_question', { reuse: 7, parts: [part(6)] }, ctx()).ok).toBe(true)
  })

  it('refuses paper_done until the marks reach the target', () => {
    expect(validatePaperCall('paper_done', { note: '' }, ctx({ marksSoFar: 20 })).ok).toBe(false)
    expect(validatePaperCall('paper_done', { note: '' }, ctx({ marksSoFar: 29 })).ok).toBe(true)
    expect(validatePaperCall('paper_done', { note: '' }, ctx({ marksSoFar: 40 })).ok).toBe(false)
  })

  it('refuses a question that would take the paper past its length, saying what is left', () => {
    // Target 30 → at most 33 marks. 30 so far + a 4-mark question = 34.
    const r = validatePaperCall(
      'add_question',
      { topic: 'Vectors', parts: [part(4)] },
      ctx({ marksSoFar: 30 })
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/3 marks? left/)
    expect(
      validatePaperCall(
        'add_question',
        { topic: 'Vectors', parts: [part(3)] },
        ctx({ marksSoFar: 30 })
      ).ok
    ).toBe(true)
    const reused = validatePaperCall(
      'add_question',
      { reuse: 7, parts: [part(6)] },
      ctx({ marksSoFar: 30 })
    )
    expect(reused.ok).toBe(false)
  })

  it('files each question under the topic he chose, so totals group by his topics', () => {
    const fresh = validatePaperCall(
      'add_question',
      { topic: 'Vectors: lines and planes', parts: [part(4)] },
      ctx()
    )
    expect(fresh.ok && fresh.value.name === 'add_question' && fresh.value.topic).toBe('Vectors')
    const old = validatePaperCall(
      'add_question',
      { reuse: 7, parts: [part(6)] },
      ctx({ bank: new Map([[7, { ...banked, topic: 'Vectors: distance to a plane' }]]) })
    )
    expect(old.ok && old.value.name === 'add_question' && old.value.topic).toBe('Vectors')
    const any = validatePaperCall(
      'add_question',
      { topic: 'Integration by parts', parts: [part(4)] },
      ctx({ topics: [] })
    )
    expect(any.ok && any.value.name === 'add_question' && any.value.topic).toBe(
      'Integration by parts'
    )
  })

  it('works out a target from minutes and subject', () => {
    expect(targetMarks(120, 'Math AA HL')).toBe(110)
    expect(targetMarks(60, 'Physics SL')).toBe(42)
  })

  it("gives Economics and Statistics their own rate, not Computer Science's, and knows Russian names", () => {
    expect(targetMarks(60, 'Economics HL')).toBe(36)
    expect(targetMarks(60, 'Statistics')).toBe(48)
    expect(targetMarks(60, 'CS HL')).toBe(42)
    expect(targetMarks(60, 'Computer Science SL')).toBe(42)
    expect(targetMarks(120, 'Математика АА HL')).toBe(110)
    expect(targetMarks(60, 'Физика SL')).toBe(42)
    expect(targetMarks(60, 'Экономика')).toBe(36)
  })
})
