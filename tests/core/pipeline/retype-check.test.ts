import { describe, expect, it } from 'vitest'
import {
  bandRect,
  checkRetype,
  showsAsPicture,
  hasFigure,
  questionCrop,
  type LineBox
} from '../../../src/core/pipeline/retype-check'
import type { QuestionPart } from '../../../src/core/papers/types'

const part = (label: string, prompt: string, marks: number): QuestionPart => ({
  label,
  prompt,
  marks,
  kind: 'math',
  scheme: []
})

const source = `3. [Maximum mark: 7]
The first term of a made-up sequence is 12 and its common ratio is 0.5.
(a) Find the fourth term. [2]
(b) Find the sum of the first 10 terms. [5]`

describe('checkRetype', () => {
  it('passes a faithful retype whose marks add up', () => {
    const parts = [
      part('a', 'The first term is $12$ and the ratio is $0.5$. Find the fourth term.', 2),
      part('b', 'Find the sum of the first $10$ terms.', 5)
    ]
    expect(checkRetype(source, parts, 7)).toEqual({ ok: true })
  })

  it('fails when a number from the page is missing', () => {
    const parts = [
      part('a', 'The first term is $12$ and the ratio is $\\frac12$. Find the fourth term.', 2),
      part('b', 'Find the sum of the first $10$ terms.', 5)
    ]
    expect(checkRetype(source, parts, 7)).toEqual({ ok: false, reason: 'numbers' })
  })

  it('fails when the part marks do not add up to the question', () => {
    const parts = [
      part('a', 'The first term is 12, ratio 0.5. Find the fourth term.', 2),
      part('b', 'Find the sum of the first 10 terms.', 4)
    ]
    expect(checkRetype(source, parts, 7)).toEqual({ ok: false, reason: 'marks' })
  })

  it('ignores the heading and the printed part marks, and skips marks when unknown', () => {
    const parts = [part('a', 'Find $x$ when $4x = 20$.', 3)]
    expect(checkRetype('5. [Maximum mark: 3]\nFind x when 4x = 20. [3]', parts, null)).toEqual({
      ok: true
    })
  })

  it('an empty retype never passes', () => {
    expect(checkRetype('Find x.', [], 4)).toEqual({ ok: false, reason: 'marks' })
  })

  it('reads thousands with commas the same as without', () => {
    const parts = [part('a', 'A made-up town has $12000$ people.', 1)]
    expect(checkRetype('A made-up town has 12,000 people. [1]', parts, 1)).toEqual({ ok: true })
  })
})

describe('questionCrop and hasFigure', () => {
  const L = (text: string, top: number): LineBox => ({ text, top, bottom: top + 0.02 })
  const page1 = [
    L('2. [Maximum mark: 4]', 0.1),
    L('Solve 5y = 20. [4]', 0.15),
    L('3. [Maximum mark: 7]', 0.5),
    L('The first term of a made-up', 0.55)
  ]
  const page2 = [L('(b) Find the sum. [5]', 0.05), L('4. [Maximum mark: 2]', 0.3)]
  const lines = new Map([
    [1, page1],
    [2, page2]
  ])

  it('runs from its first line to the next question on the same page', () => {
    const crop = questionCrop({
      pages: [1, 1],
      text: '2. [Maximum mark: 4]\nSolve 5y = 20. [4]',
      number: '2',
      lines,
      next: { page: 1, text: '3. [Maximum mark: 7]\nThe first term', number: '3' }
    })
    expect(crop).toHaveLength(1)
    expect(crop[0].page).toBe(1)
    expect(crop[0].top).toBeCloseTo(0.09)
    expect(crop[0].bottom).toBeCloseTo(0.495)
  })

  it('crosses a page and stops at the next question there', () => {
    const crop = questionCrop({
      pages: [1, 2],
      text: '3. [Maximum mark: 7]\nThe first term',
      number: '3',
      lines,
      next: { page: 2, text: '4. [Maximum mark: 2]', number: '4' }
    })
    expect(crop.map((c) => c.page)).toEqual([1, 2])
    expect(crop[0].top).toBeCloseTo(0.49)
    expect(crop[0].bottom).toBe(1)
    expect(crop[1].top).toBe(0)
    expect(crop[1].bottom).toBeCloseTo(0.295)
  })

  it('goes to the page end for the last question, and finds it by number', () => {
    const crop = questionCrop({
      pages: [2, 2],
      text: 'Text the PDF scrambled',
      number: '4',
      lines,
      next: null
    })
    expect(crop[0].top).toBeCloseTo(0.29)
    expect(crop[0].bottom).toBe(1)
  })

  it('a figure word or a tall gap between lines means a figure', () => {
    const full = [{ page: 1, top: 0, bottom: 1 }]
    expect(hasFigure('The table shows made-up data.', full, new Map())).toBe(true)
    expect(hasFigure('Solve 5y = 20.', [{ page: 1, top: 0, bottom: 0.4 }], lines)).toBe(false)
    expect(hasFigure('Solve 5y = 20.', full, lines)).toBe(true) // 0.17 to 0.5 is empty
  })
})

describe('bandRect', () => {
  it('cuts the page between top and bottom', () => {
    expect(bandRect(1000, 1400, '0.1', '0.5')).toEqual({ x: 0, y: 140, width: 1000, height: 560 })
  })
  it('refuses a missing, reversed or out-of-page band', () => {
    expect(bandRect(1000, 1400, null, '0.5')).toBeNull()
    expect(bandRect(1000, 1400, '0.6', '0.5')).toBeNull()
    expect(bandRect(1000, 1400, '-1', '0.5')).toBeNull()
    expect(bandRect(1000, 1400, 'x', '0.5')).toBeNull()
  })
})

describe('showsAsPicture', () => {
  const base = {
    id: 1,
    pastPaperId: 1,
    number: '1',
    pages: [1, 1] as [number, number],
    topic: '',
    commandTerms: [],
    marks: 4,
    text: 'Solve 5y = 20. [4]',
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
    retype: [part('a', 'Solve $5y = 20$.', 4)],
    showAs: null,
    hasFigure: false,
    crop: [{ page: 1, top: 0, bottom: 0.4 }]
  }
  it('text by default, a picture for a figure or a failed retype, his choice above both', () => {
    expect(showsAsPicture(base)).toBe(false)
    expect(showsAsPicture({ ...base, hasFigure: true })).toBe(true)
    expect(showsAsPicture({ ...base, retype: [part('a', 'Solve it.', 4)] })).toBe(true)
    expect(showsAsPicture({ ...base, retype: [] })).toBe(true)
    expect(showsAsPicture({ ...base, hasFigure: true, showAs: 'text' })).toBe(false)
    expect(showsAsPicture({ ...base, showAs: 'picture' })).toBe(true)
    expect(showsAsPicture({ ...base, showAs: 'picture', crop: [] })).toBe(false)
  })
})
