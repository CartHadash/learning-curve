import { describe, expect, it } from 'vitest'
import { schemesVisible, secondsLeft, unansweredParts } from '../../src/core/papers/attempt'
import type { PaperQuestion } from '../../src/core/papers/types'

const q = (id: string, labels: string[]): PaperQuestion => ({
  id,
  paperId: 'p',
  position: Number(id.slice(1)),
  topic: 'Vectors',
  pastQuestionId: null,
  source: null,
  parts: labels.map((label) => ({ label, prompt: '', marks: 2, kind: 'math', scheme: [] }))
})

describe('attempt helpers', () => {
  it('names unanswered parts, counting a photo as answering its whole question', () => {
    const qs = [q('q1', ['a', 'b']), q('q2', ['a'])]
    expect(unansweredParts(qs, { 'q1:a': { latex: '2' } }, {})).toEqual(['1(b)', '2'])
    expect(unansweredParts(qs, { 'q1:a': { latex: '2' } }, { q2: ['/p.jpg'] })).toEqual(['1(b)'])
    expect(unansweredParts(qs, { 'q1:a': { latex: '  ' } }, { q1: [], q2: ['/p.jpg'] })).toEqual([
      '1(a)',
      '1(b)'
    ])
  })

  it('counts down from the start, on the wall clock, never below zero', () => {
    const start = '2026-11-18T10:00:00Z'
    expect(secondsLeft(start, 30, new Date('2026-11-18T10:10:00Z'))).toBe(20 * 60)
    expect(secondsLeft(start, 30, new Date('2026-11-18T11:00:00Z'))).toBe(0)
  })
})

describe('schemesVisible', () => {
  it('a second sitting gets only what a first sitting would', () => {
    // An earlier marking was confirmed, so the scheme is open, but not while he sits it again.
    expect(schemesVisible(true, 'sitting')).toBe(false)
    expect(schemesVisible(true, 'draft')).toBe(true)
    expect(schemesVisible(false, 'draft')).toBe(false)
    expect(schemesVisible(true, null)).toBe(true)
  })
})
