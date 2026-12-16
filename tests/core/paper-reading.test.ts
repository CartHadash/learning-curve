import { describe, expect, it } from 'vitest'
import {
  cleanSelfMarks,
  correctionExamples,
  questionsToRead,
  readingCorrections,
  selfMarkDraft,
  validateReading
} from '../../src/core/papers/reading'
import type { PaperAttempt, PaperQuestion } from '../../src/core/papers/types'

const q = (id: string, position: number, labels: Array<[string, number]>): PaperQuestion => ({
  id,
  paperId: 'p',
  position,
  topic: 'Vectors',
  parts: labels.map(([label, marks]) => ({
    label,
    prompt: 'P',
    marks,
    kind: 'math',
    scheme: []
  })),
  pastQuestionId: null,
  source: null
})
const qs = [
  q('q1', 1, [
    ['a', 2],
    ['b', 3]
  ]),
  q('q2', 2, [['a', 4]])
]
const attempt = (over: Partial<PaperAttempt>): PaperAttempt => ({
  id: 'a',
  paperId: 'p',
  mode: 'print',
  startedAt: 't',
  secondsUsed: 0,
  answers: {},
  photos: {},
  draft: null,
  confirmed: null,
  status: 'sitting',
  error: null,
  ...over
})

describe('reading his written answers', () => {
  it('reads only photographed questions he did not mark himself', () => {
    const a = attempt({
      photos: { q1: ['/1.jpg'], q2: ['/2.jpg'] },
      selfMarks: { 'q2:a': 3 }
    })
    expect(questionsToRead(a, qs).map((x) => x.id)).toEqual(['q1'])
  })

  it('his own marks become draft marks; bad ones are dropped', () => {
    const own = cleanSelfMarks({ 'q1:a': 2, 'q1:b': 9, 'q2:a': 1.5, 'q9:a': 1, 'q2:x': 0 }, qs)
    expect(own).toEqual({ 'q1:a': 2 })
    expect(selfMarkDraft(qs, own)).toEqual([
      expect.objectContaining({ questionId: 'q1', label: 'a', awarded: 2, comment: '' })
    ])
  })

  it('keeps only unsure bits that are in the write-out, and refuses unknown parts', () => {
    const ok = validateReading(
      { questionId: 'q1', label: 'a', text: ' x = 7 ', unsure: ['7', 'nowhere'] },
      qs
    )
    expect(ok).toEqual({
      ok: true,
      value: { questionId: 'q1', label: 'a', text: 'x = 7', unsure: ['7'] }
    })
    expect(validateReading({ questionId: 'q1', label: 'c', text: '' }, qs).ok).toBe(false)
    expect(validateReading({ questionId: 'q3', label: 'a', text: '' }, qs).ok).toBe(false)
  })

  it('a part he rewrote becomes a correction, shown to the reader next time', () => {
    const read = [
      { questionId: 'q1', label: 'a', text: 'x = 7', unsure: ['7'] },
      { questionId: 'q1', label: 'b', text: 'y = 2', unsure: [] }
    ]
    const cs = readingCorrections(read, [
      { questionId: 'q1', label: 'a', text: 'x = 1 ' },
      { questionId: 'q1', label: 'b', text: 'y = 2' }
    ])
    expect(cs).toEqual([{ readAs: 'x = 7', corrected: 'x = 1' }])
    expect(correctionExamples(cs)).toContain('"x = 7" → "x = 1"')
    expect(correctionExamples([])).toBe('')
  })
})
