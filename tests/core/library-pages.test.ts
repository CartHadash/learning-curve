import { describe, expect, it } from 'vitest'
import { pageChunks, parsePageLines } from '../../src/core/library/pages'

describe('pageChunks', () => {
  it('splits a book into page ranges of a fixed size', () => {
    expect(pageChunks(95, 40)).toEqual([
      [1, 40],
      [41, 80],
      [81, 95]
    ])
    expect(pageChunks(0, 40)).toEqual([])
  })
})

describe('parsePageLines', () => {
  it('reads one JSON page per line and skips anything malformed', () => {
    const out = '{"page":1,"text":"Alpha"}\n{"page":2,"text":"Beta \\u00e9"}\nnot json\n\n'
    expect(parsePageLines(out)).toEqual([
      { page: 1, text: 'Alpha' },
      { page: 2, text: 'Beta é' }
    ])
  })
})
