import { describe, expect, it } from 'vitest'
import {
  findContents,
  formatContents,
  parseContentsLines,
  sectionFor,
  type OutlineEntry
} from '../../src/core/library/contents'
import { looksScanned } from '../../src/core/library/pages'
import { spotlightQuery } from '../../src/core/library/query'

describe('looksScanned', () => {
  it('flags pages with next to no text, which are probably pictures of a page', () => {
    expect(looksScanned('')).toBe(true)
    expect(looksScanned('  12 \n ')).toBe(true)
    expect(looksScanned('Figure 3.2')).toBe(true)
    expect(looksScanned('The three-way handshake opens a TCP connection.')).toBe(false)
    // A slide with only a title of 20 letters is still a picture (picture slides design §1).
    expect(looksScanned('2) Fictitious Integrals')).toBe(true)
  })
})

describe('parseContentsLines', () => {
  it('reads "title …… page" lines, with numbered sections one level down', () => {
    const text = [
      'Contents',
      'Introduction  vii',
      '1 Algorithmic thinking .......... 12',
      '1.1 Searching and sorting   15',
      '1.2 Big O notation . . . . . 21',
      'Chapter 2 Networks 40',
      '2018 exam board',
      'Index 300'
    ].join('\n')
    expect(parseContentsLines(text)).toEqual([
      { title: '1 Algorithmic thinking', printed: 12, depth: 0 },
      { title: '1.1 Searching and sorting', printed: 15, depth: 1 },
      { title: '1.2 Big O notation', printed: 21, depth: 1 },
      { title: 'Chapter 2 Networks', printed: 40, depth: 0 },
      { title: 'Index', printed: 300, depth: 0 }
    ])
  })

  it('nests lettered sections (A1.1) and drops stray leader dots before a title', () => {
    expect(parseContentsLines('. A2 Networks 121\nA2.1 Network fundamentals 122')).toEqual([
      { title: 'A2 Networks', printed: 121, depth: 0 },
      { title: 'A2.1 Network fundamentals', printed: 122, depth: 1 }
    ])
  })
})

/** A small "book": front matter, a contents page, then chapters that start 6 pages after their printed number. */
function book(): Map<number, string> {
  const pages = new Map<number, string>()
  pages.set(1, 'Computer Science for the IB Diploma')
  pages.set(2, 'Contents\n1 Algorithms 1\n2 Networks 5\n3 Databases 9\nIndex 14')
  pages.set(3, 'Preface: how to use this book, and why it was written for you.')
  for (let n = 4; n <= 22; n++) pages.set(n, `Body text of page ${n}, nothing in particular here.`)
  pages.set(7, '1 Algorithms\nAn algorithm is a finite sequence of steps.')
  pages.set(11, '2 Networks\nA network connects devices so they can share data.')
  pages.set(15, '3 Databases\nA database stores data in an organised way.')
  pages.set(20, 'Index\nalgorithm, 1; network, 5')
  return pages
}

describe('findContents', () => {
  it('finds the printed contents page and turns printed page numbers into PDF page numbers', () => {
    const pages = book()
    expect(findContents((n) => pages.get(n), 22)).toEqual([
      { title: '1 Algorithms', page: 7, depth: 0 },
      { title: '2 Networks', page: 11, depth: 0 },
      { title: '3 Databases', page: 15, depth: 0 },
      { title: 'Index', page: 20, depth: 0 }
    ])
  })

  it('gives up rather than guess when the headings cannot be found in the book', () => {
    const pages = book()
    for (const n of [7, 11, 15, 20]) pages.set(n, 'Body text with no headings at all.')
    expect(findContents((n) => pages.get(n), 22)).toEqual([])
  })

  it('finds nothing in a file with no contents page', () => {
    const pages = new Map([[1, 'Paper 1, November 2024. Answer all questions.']])
    expect(findContents((n) => pages.get(n), 1)).toEqual([])
  })
})

describe('sectionFor and formatContents', () => {
  const outline: OutlineEntry[] = [
    { title: 'Algorithms', page: 7, depth: 0 },
    { title: 'Big O notation', page: 9, depth: 1 },
    { title: 'Networks', page: 11, depth: 0 }
  ]

  it('names the chapter (and section) a page falls in', () => {
    expect(sectionFor(outline, 3)).toBeNull()
    expect(sectionFor(outline, 8)).toBe('Algorithms')
    expect(sectionFor(outline, 10)).toBe('Algorithms › Big O notation')
    expect(sectionFor(outline, 30)).toBe('Networks')
  })

  it('writes a chapter map with PDF page numbers', () => {
    expect(formatContents('book.pdf', outline, 'bookmarks')).toBe(
      [
        'Chapter map of book.pdf (from its bookmarks; page numbers are PDF pages, as read_pages uses):',
        '- Algorithms: p. 7',
        '  - Big O notation: p. 9',
        '- Networks: p. 11'
      ].join('\n')
    )
    expect(formatContents('paper.pdf', [], null)).toMatch(/no chapter map/)
  })
})

describe('spotlightQuery', () => {
  it('asks Spotlight for PDFs, Python files and notebooks whose text contains every word', () => {
    const types =
      '(kMDItemContentTypeTree == "com.adobe.pdf" || kMDItemFSName == "*.py"c || kMDItemFSName == "*.ipynb"c)'
    expect(spotlightQuery('Big-O "notation"')).toBe(
      `${types} && kMDItemTextContent == "big*"cdw && kMDItemTextContent == "notation*"cdw`
    )
    // His PDFs are often American: "normalisation" alone found none of them (2026-11-18).
    expect(spotlightQuery('normalisation')).toBe(
      `${types} && (kMDItemTextContent == "normalisation*"cdw || kMDItemTextContent == "normalization*"cdw)`
    )
    expect(spotlightQuery('" *')).toBeNull()
  })
})
