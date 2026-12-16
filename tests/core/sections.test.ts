import { describe, expect, it } from 'vitest'
import { splitSections, type Section } from '../../src/core/pipeline/sections'

const pages = (...texts: string[]): Array<{ page: number; text: string }> =>
  texts.map((text, i) => ({ page: i + 1, text }))

/** Every page is in exactly one section, in order. */
function covers(sections: Section[], n: number): boolean {
  const seen = sections.flatMap((s) =>
    Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i)
  )
  return seen.length === n && seen.every((p, i) => p === i + 1)
}

describe('splitSections', () => {
  it('follows the outline, with the pages before it as their own section', () => {
    const ps = pages(
      'Cover of made-up notes',
      'Waves start',
      'More waves',
      'Optics start',
      'More optics'
    )
    const s = splitSections({
      pages: ps,
      outline: [
        { title: 'Made-up waves', page: 2, depth: 0 },
        { title: 'Made-up optics', page: 4, depth: 0 }
      ],
      units: false
    })
    expect(s).toEqual([
      { title: 'Cover of made-up notes', from: 1, to: 1 },
      { title: 'Made-up waves', from: 2, to: 3 },
      { title: 'Made-up optics', from: 4, to: 5 }
    ])
    expect(covers(s, 5)).toBe(true)
  })

  it('slides and photos are one section each; a slide carrying on its title joins it', () => {
    const ps = pages(
      'Made-up speed\nv = f λ',
      'Made-up speed\nan example',
      'Made-up energy\nE = hf'
    )
    const s = splitSections({ pages: ps, outline: [], units: true })
    expect(s).toEqual([
      { title: 'Made-up speed', from: 1, to: 2 },
      { title: 'Made-up energy', from: 3, to: 3 }
    ])
  })

  it('finds headings in notes: markdown and numbered ones, line numbers ignored', () => {
    const ps = pages(
      ' 1 | # Made-up kinematics\n 2 | some text',
      ' 81 | more text\n 82 | still more',
      '161 | ## 2.1 Made-up forces\n162 | text',
      '3.2 Made-up momentum\nThe momentum is conserved.'
    )
    const s = splitSections({ pages: ps, outline: [], units: false })
    expect(s).toEqual([
      { title: 'Made-up kinematics', from: 1, to: 2 },
      { title: '2.1 Made-up forces', from: 3, to: 3 },
      { title: '3.2 Made-up momentum', from: 4, to: 4 }
    ])
  })

  it('a long run without headings is cut every few pages; a file without any in short runs', () => {
    const many = pages(...Array.from({ length: 7 }, (_, i) => `plain made-up page ${i + 1}.`))
    const s = splitSections({ pages: many, outline: [], units: false })
    expect(s.map((x) => [x.from, x.to])).toEqual([
      [1, 3],
      [4, 6],
      [7, 7]
    ])
    expect(s[0].title).toBe('plain made-up page 1.')
    expect(covers(s, 7)).toBe(true)
  })

  it('an empty file has no sections; a page with no text keeps an empty title', () => {
    expect(splitSections({ pages: [], outline: [], units: false })).toEqual([])
    expect(splitSections({ pages: pages(''), outline: [], units: true })).toEqual([
      { title: '', from: 1, to: 1 }
    ])
  })
})
