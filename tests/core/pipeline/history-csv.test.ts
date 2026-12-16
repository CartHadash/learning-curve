import { describe, expect, it } from 'vitest'
import {
  HistoryCsvError,
  historyKey,
  matchHistory,
  parseHistoryCsv,
  type BankPaper
} from '../../../src/core/pipeline/history-csv'

const HEADER =
  'canonical_key,pack_file,pack_page,markscheme_page,subtopic,marks,used_in_custom_paper'

describe('parseHistoryCsv', () => {
  it('reads the four columns it needs and ignores the rest', () => {
    const rows = parseHistoryCsv(
      [HEADER, 'k1,Made-up pack,3,10,1.2,5,Mock A', 'k2,Made-up pack,4,11,1.3,6,'].join('\n')
    )
    expect(rows).toEqual([
      { row: 2, file: 'Made-up pack', page: 3, key: null, usedIn: 'Mock A' },
      { row: 3, file: 'Made-up pack', page: 4, key: null, usedIn: null }
    ])
  })

  it('handles quoted fields with commas, doubled quotes, CRLF and a byte order mark', () => {
    const text =
      '﻿pack_id,pack_file,pack_page,used_in_custom_paper\r\n' +
      'N7,"Pack, part 2",5,"Mock ""B"", Nov"\r\n'
    expect(parseHistoryCsv(text)).toEqual([
      { row: 2, file: 'Pack, part 2', page: 5, key: 'N7', usedIn: 'Mock "B", Nov' }
    ])
  })

  it('skips blank lines but keeps spreadsheet row numbers', () => {
    const rows = parseHistoryCsv(['pack_file,pack_page', '', 'A,1', ''].join('\n'))
    expect(rows).toEqual([{ row: 3, file: 'A', page: 1, key: null, usedIn: null }])
  })

  it('a file without pack_file or pack_page is refused', () => {
    expect(() => parseHistoryCsv('name,page\nA,1')).toThrow(HistoryCsvError)
  })
})

describe('matchHistory', () => {
  const papers: BankPaper[] = [
    {
      fileName: 'Made-up pack.pdf',
      questions: [
        { id: 1, sourceKey: 'N7', pages: [2, 3] },
        { id: 2, sourceKey: null, pages: [4, 4] },
        { id: 3, sourceKey: null, pages: [5, 5] },
        { id: 4, sourceKey: null, pages: [5, 6] }
      ]
    },
    { fileName: 'Twin.pdf', questions: [{ id: 9, sourceKey: null, pages: [1, 1] }] },
    { fileName: 'twin.PDF', questions: [{ id: 10, sourceKey: null, pages: [1, 1] }] }
  ]
  const row = (
    r: number,
    file: string,
    page: number,
    key: string | null = null,
    usedIn: string | null = null
  ): ReturnType<typeof parseHistoryCsv>[number] => ({ row: r, file, page, key, usedIn })

  it('matches by key first, then by the page inside one question', () => {
    const out = matchHistory(
      [row(2, 'Made-up pack', 9, 'N7'), row(3, 'Folder/Made-up pack.pdf', 4)],
      papers
    )
    expect(out.matched.map((m) => [m.row.row, m.questionId])).toEqual([
      [2, 1],
      [3, 2]
    ])
    expect(out.unmatched).toEqual([])
  })

  it('lists rows it cannot place and never guesses', () => {
    const out = matchHistory(
      [
        row(2, 'Unknown pack', 1),
        row(3, 'Made-up pack', 5),
        row(4, 'Made-up pack', 40),
        row(5, 'Twin', 1),
        row(6, '', 1)
      ],
      papers
    )
    expect(out.matched).toEqual([])
    expect(out.unmatched).toEqual([
      { row: 2, reason: 'no-file' },
      { row: 3, reason: 'no-question' },
      { row: 4, reason: 'no-question' },
      { row: 5, reason: 'no-file' },
      { row: 6, reason: 'no-file' }
    ])
  })

  it('a key that is not in the file falls back to the page', () => {
    const out = matchHistory([row(2, 'Made-up pack', 4, 'X99')], papers)
    expect(out.matched[0].questionId).toBe(2)
  })
})

describe('historyKey', () => {
  it('is the same for the same row and differs by paper used in', () => {
    const a = { row: 2, file: 'P', page: 1, key: 'N1', usedIn: 'Mock A' }
    expect(historyKey(a)).toBe(historyKey({ ...a, row: 7, file: ' p.pdf ' }))
    expect(historyKey(a)).not.toBe(historyKey({ ...a, usedIn: 'Mock B' }))
  })
})
