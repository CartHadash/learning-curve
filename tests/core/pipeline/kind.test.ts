import { describe, expect, it } from 'vitest'
import { guessKind } from '../../../src/core/pipeline/kind'

const bar = (i: number): string =>
  `Q${i} Nov 2017 · SL · Question ${i} Q1 Made-up topic — Some made-up skill\nA made-up question.\n5 marks`

describe('guessKind', () => {
  it('a scheme name is a scheme', () => {
    expect(guessKind({ name: 'Made up pack - Markscheme.pdf', pages: 30, sample: [] })).toEqual({
      kind: 'scheme',
      reason: 'scheme-name'
    })
  })

  it('ten question bars make a bank', () => {
    const sample = Array.from({ length: 10 }, (_, i) => bar(i + 1))
    expect(guessKind({ name: 'Made up pack.pdf', pages: 200, sample })).toEqual({
      kind: 'bank',
      reason: 'question-bars'
    })
  })

  it('nine question bars are not enough on their own', () => {
    const sample = Array.from({ length: 9 }, (_, i) => bar(i + 1))
    expect(guessKind({ name: 'Made up pack.pdf', pages: 200, sample }).kind).toBe('other')
  })

  it('a contents page with twenty entries makes a bank, even run together on one line', () => {
    const entries = Array.from(
      { length: 20 },
      (_, i) =>
        `Q${i + 1} ${i % 2 ? 'May' : 'Nov'} 2019 SL Q${i + 2} Made-up topic . . . . ${i + 3}`
    )
    expect(guessKind({ name: 'Pack.pdf', pages: 150, sample: [entries.join(' ')] })).toEqual({
      kind: 'bank',
      reason: 'contents'
    })
    expect(guessKind({ name: 'Pack.pdf', pages: 150, sample: [entries.join('\n')] }).kind).toBe(
      'bank'
    )
  })

  it('a short file with an exam header is a paper', () => {
    expect(
      guessKind({
        name: 'Made up exam.pdf',
        pages: 16,
        sample: ['Candidate session number\nInstructions to candidates', '1. [Maximum mark: 5]']
      })
    ).toEqual({ kind: 'paper', reason: 'exam-header' })
  })

  it('a long file with an exam header is not a paper', () => {
    expect(
      guessKind({ name: 'Made up book.pdf', pages: 90, sample: ['1. [Maximum mark: 5]'] }).kind
    ).toBe('other')
  })

  it('plain notes are other', () => {
    expect(
      guessKind({
        name: 'My notes.pdf',
        pages: 4,
        sample: ['Some notes about made-up things.', 'More notes.']
      })
    ).toEqual({ kind: 'other', reason: 'default' })
  })

  it('size alone never makes a bank', () => {
    expect(
      guessKind({ name: 'Huge.pdf', pages: 120, sample: ['Plain text with no patterns.'] })
    ).toEqual({ kind: 'other', reason: 'default' })
  })
})
