import { describe, expect, it } from 'vitest'
import {
  formatPages,
  formatSearchResults,
  MAX_PAGE_CHARS,
  type Hit
} from '../../src/core/library/format'

describe('formatSearchResults', () => {
  it('lists each hit with the file id to read it by, the file name, the page and the snippet', () => {
    const t = formatSearchResults('handshake', [
      {
        fileId: 4,
        name: 'Networks.pdf',
        path: '/x/Networks.pdf',
        page: 7,
        snippet: 'the TCP three-way «handshake»'
      }
    ])
    expect(t).toContain('file 4')
    expect(t).toContain('Networks.pdf')
    expect(t).toContain('p. 7')
    expect(t).toContain('«handshake»')
    expect(t).toMatch(/read_pages/)
  })

  it('says plainly when nothing matched', () => {
    expect(formatSearchResults('quaternion', [])).toMatch(/nothing.*quaternion/i)
  })
})

describe('formatPages', () => {
  it('labels each page and stops at the size cap', () => {
    const long = 'x'.repeat(MAX_PAGE_CHARS)
    const t = formatPages('Book.pdf', [
      { page: 3, text: 'Short page.' },
      { page: 4, text: long },
      { page: 5, text: 'Never reached.' }
    ])
    expect(t).toContain('Book.pdf, page 3')
    expect(t).toContain('Short page.')
    expect(t).not.toContain('Never reached.')
    expect(t.length).toBeLessThan(MAX_PAGE_CHARS + 400)
    expect(t).toMatch(/cut off/i)
  })
})

describe('scans, chapters and files not yet indexed', () => {
  it('names the chapter a hit is in, and lists files Spotlight found that are not indexed yet', () => {
    const t = formatSearchResults(
      'normalisation',
      [
        {
          fileId: 2,
          name: 'Textbook.pdf',
          path: '/x/Textbook.pdf',
          page: 189,
          snippet: '«normalization»',
          section: 'Databases › Normal forms'
        }
      ],
      [{ fileId: 9, name: 'Mock paper 1.pdf' }]
    )
    expect(t).toContain('p. 189 (Databases › Normal forms)')
    expect(t).toMatch(/not.*indexed.*file 9, Mock paper 1\.pdf/is)
  })

  it('still offers the unindexed files when the index found nothing', () => {
    const t = formatSearchResults('entropy', [], [{ fileId: 9, name: 'Notes.pdf' }])
    expect(t).toContain('file 9, Notes.pdf')
  })

  it('warns that text read from a scan may have misread words', () => {
    expect(formatPages('Scan.pdf', [{ page: 1, text: 'Paper 1', scanned: true }])).toMatch(
      /Scan\.pdf, page 1 \(read from a scan/
    )
  })
})

describe('lesson files first', () => {
  it("lists hits in the lesson's own files before the rest of the library", () => {
    const hit = (fileId: number, name: string): Hit => ({
      fileId,
      name,
      path: `/x/${name}`,
      page: 1,
      snippet: 's'
    })
    const t = formatSearchResults('x', [hit(2, 'Book.pdf'), hit(1, 'Sheet.pdf')], [], new Set([1]))
    expect(t.indexOf('Sheet.pdf')).toBeLessThan(t.indexOf('Book.pdf'))
    expect(t).toMatch(
      /In this lesson's files:[\s\S]*Sheet[\s\S]*Elsewhere in his library:[\s\S]*Book/
    )
  })
})

describe('formatPages: code files', () => {
  it('an empty page of a code file never suggests looking at a picture', () => {
    const t = formatPages('loops.py', [])
    expect(t).not.toContain('view_page')
    expect(t).toMatch(/no text/)
  })
})
