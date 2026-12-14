import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { LibraryReader, type ReaderDeps } from '../../src/main/library/library-reader'

let repo: LibraryRepo
let calls: string[]
let tmp: string

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new LibraryRepo(db)
  repo.setFolders(['/lib'])
  calls = []
  tmp = mkdtempSync(join(tmpdir(), 'lc-reader-'))
})

function reader(over: Partial<ReaderDeps> = {}): LibraryReader {
  return new LibraryReader({
    repo,
    pdf: {
      pages: async (file, from, to) => {
        calls.push(`pages:${file}:${from}-${to}`)
        return [
          { page: from, text: `text read straight from ${file}, page ${from}, about entropy` }
        ]
      },
      ocr: async (file, from, to) => {
        calls.push(`ocr:${file}:${from}-${to}`)
        return [{ page: from, text: 'Question 3: define normalisation.' }]
      },
      render: async (file, page, out) => {
        calls.push(`render:${file}:${page}`)
        writeFileSync(out, Buffer.from([0xff, 0xd8, 0xff]))
        return { width: 10, height: 14 }
      }
    },
    spotlight: async (query, folders) => {
      calls.push(`spotlight:${query}:${folders.join(',')}`)
      return ['/lib/new.pdf', '/elsewhere/other.pdf', '/lib/book.pdf']
    },
    tempDir: tmp,
    ...over
  })
}

/** An indexed book with a chapter map, and a file found but not yet indexed. */
function library(): { book: number; fresh: number } {
  const book = repo.upsertFile('/lib', { path: '/lib/book.pdf', size: 1, mtimeMs: 1 })
  repo.addPages(book, [
    { page: 5, text: 'Entropy measures the information in a message.' },
    { page: 9, text: 'More entropy, in the networks chapter.' }
  ])
  repo.setOutline(
    book,
    [
      { title: 'Information', page: 4, depth: 0 },
      { title: 'Networks', page: 8, depth: 0 }
    ],
    'bookmarks'
  )
  repo.addScans(book, [12])
  repo.setFileIndexed(book, 20)
  const fresh = repo.upsertFile('/lib', { path: '/lib/new.pdf', size: 1, mtimeMs: 1 })
  return { book, fresh }
}

describe('LibraryReader', () => {
  it('labels hits with their chapter, and asks Spotlight about files not indexed yet', async () => {
    const { fresh } = library()
    const r = await reader().search('entropy', 8)
    expect(r.hits.map((h) => [h.page, h.section]).sort()).toEqual([
      [5, 'Information'],
      [9, 'Networks']
    ])
    // Only library files still waiting to be indexed are offered, not indexed or outside ones.
    expect(r.unindexed).toEqual([{ fileId: fresh, name: 'new.pdf' }])
    expect(calls).toContain('spotlight:entropy:/lib')
  })

  it('leaves Spotlight alone once everything is indexed', async () => {
    const { fresh } = library()
    repo.setFileIndexed(fresh, 3)
    const r = await reader().search('entropy', 8)
    expect(r.unindexed).toEqual([])
    expect(calls.some((c) => c.startsWith('spotlight'))).toBe(false)
  })

  it('reads a scanned page by OCR the moment it is asked for, and keeps the result', async () => {
    const { book } = library()
    const first = await reader().read(book, [12])
    expect(first?.pages).toEqual([
      { page: 12, text: 'Question 3: define normalisation.', scanned: true }
    ])
    expect(repo.stats().scansPending).toBe(0)
    await reader().read(book, [12])
    expect(calls.filter((c) => c.startsWith('ocr'))).toHaveLength(1)
  })

  it('reads pages of a file that is not indexed yet straight from the PDF', async () => {
    const { fresh } = library()
    const r = await reader().read(fresh, [2])
    expect(r?.name).toBe('new.pdf')
    expect(r?.pages[0].text).toContain('straight from /lib/new.pdf, page 2')
  })

  it('draws a page as a JPEG for Claude to look at, and tidies the picture away', async () => {
    const { book } = library()
    const v = await reader().view(book, 3)
    expect(v).toEqual({
      name: 'book.pdf',
      image: { mediaType: 'image/jpeg', base64: Buffer.from([0xff, 0xd8, 0xff]).toString('base64') }
    })
    expect(readdirSync(tmp)).toEqual([])
    expect(await reader().view(book, 21)).toBeNull() // past the end of the book
    expect(await reader().view(999, 1)).toBeNull()
  })

  it('gives the chapter map', () => {
    const { book } = library()
    expect(reader().contents(book)).toMatchObject({ name: 'book.pdf', source: 'bookmarks' })
    expect(reader().contents(999)).toBeNull()
  })
})
