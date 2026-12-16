import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { HistoryImport } from '../../src/main/pipeline/history-import'
import { HistoryCsvError } from '../../src/core/pipeline/history-csv'
import type { NewPastQuestion } from '../../src/core/papers/types'

let papers: PapersRepo
let history: HistoryImport
let ids: number[]

const q = (number: string, pages: [number, number], sourceKey: string | null): NewPastQuestion => ({
  number,
  pages,
  topic: '',
  commandTerms: [],
  marks: 4,
  text: `Made-up question ${number}`,
  parts: [],
  schemeSource: null,
  needsCheck: false,
  sourceKey
})

/** A made-up history file: two uses, one row with no paper, one row for a file not in the app. */
const CSV = [
  'canonical_key,pack_file,pack_page,pack_id,markscheme_page,subtopic,marks,used_in_custom_paper',
  'c1,Made-up pack.pdf,2,N1,9,1.1,4,Mock A',
  'c2,Made-up pack.pdf,3,,10,1.2,4,"Mock B, retake"',
  'c3,Made-up pack.pdf,2,N1,9,1.1,4,',
  'c4,Not in the app.pdf,1,,1,1.1,4,Mock A'
].join('\n')

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  papers = new PapersRepo(db)
  const lib = new LibraryRepo(db)
  const fileId = lib.upsertFile('/lib', { path: '/lib/Made-up pack.pdf', size: 1, mtimeMs: 1 })
  const p = papers.addPastPaper({
    fileId,
    subject: 'Made-up',
    paper: '',
    session: '',
    kind: 'bank'
  })
  papers.addPastQuestions(p.id, [q('1', [2, 2], 'N1'), q('2', [3, 3], null)])
  ids = papers.pastQuestions(p.id).map((x) => x.id)
  history = new HistoryImport({ papers, library: lib, now: () => '2026-12-15T10:00:00Z' })
})

describe('HistoryImport', () => {
  it('adds one use per used row and lists the rows it could not place', () => {
    expect(history.run(CSV)).toEqual({
      matched: 3,
      uses: 2,
      unmatched: [{ row: 5, reason: 'no-file' }]
    })
    const [one, two] = ids.map((id) => papers.getPastQuestion(id))
    expect([one?.useCount, two?.useCount]).toEqual([1, 1])
    // The history has no dates, so the last-used date is left alone.
    expect(one?.lastUsedAt).toBeNull()
  })

  it('importing the same file again does not double the counts', () => {
    history.run(CSV)
    expect(history.run(CSV).uses).toBe(0)
    expect(ids.map((id) => papers.getPastQuestion(id)?.useCount)).toEqual([1, 1])
  })

  it('a file without the needed columns is refused and changes nothing', () => {
    expect(() => history.run('a,b\n1,2')).toThrow(HistoryCsvError)
    expect(ids.map((id) => papers.getPastQuestion(id)?.useCount)).toEqual([0, 0])
  })
})
