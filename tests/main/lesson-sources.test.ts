import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { LibraryIndexer } from '../../src/main/library/indexer'
import { LessonSources } from '../../src/main/library/lesson-sources'

let sessions: SessionsRepo
let library: LibraryRepo
let reads: string[]

function indexer(paused: 'battery' | null = null): LibraryIndexer {
  return new LibraryIndexer({
    repo: library,
    pdf: {
      info: async () => ({ pages: 2, outline: [] }),
      pages: async (file, from, to) => {
        reads.push(`${file}:${from}-${to}`)
        return Array.from({ length: to - from + 1 }, (_, i) => ({
          page: from + i,
          text: `${file} page ${from + i}: the second law of thermodynamics`
        }))
      },
      ocr: async () => []
    },
    scan: async () => ({ files: [{ path: '/lib/Book.pdf', size: 1, mtimeMs: 1 }], unreadable: [] }),
    power: { paused: () => paused },
    emit: () => undefined,
    rest: async () => undefined
  })
}

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  library = new LibraryRepo(db)
  library.setFolders(['/lib'])
  reads = []
})

describe('LessonSources', () => {
  const stat = async (): Promise<{ size: number; mtimeMs: number }> => ({ size: 1, mtimeMs: 1 })

  it('attaches a PDF from anywhere, reading it at once even on low battery', async () => {
    const s = sessions.createSession('Thermodynamics', 'sonnet')
    const sources = new LessonSources({ sessions, library, indexer: indexer('battery'), stat })
    const list = await sources.attach(s.id, ['/Users/him/Desktop/Worksheet.pdf'])
    expect(list).toMatchObject([{ name: 'Worksheet.pdf', pages: 2, status: 'indexed' }])
    expect(library.search('thermodynamics', 8)[0]).toMatchObject({ name: 'Worksheet.pdf' })
    expect(sessions.listSources(s.id)).toHaveLength(1)
  })

  it('does not read a file again that the library already has, and attaches it only once', async () => {
    const s = sessions.createSession('Thermodynamics', 'sonnet')
    await indexer().runOnce()
    reads = []
    const sources = new LessonSources({ sessions, library, indexer: indexer(), stat })
    await sources.attach(s.id, ['/lib/Book.pdf'])
    await sources.attach(s.id, ['/lib/Book.pdf'])
    expect(reads).toEqual([])
    expect(sessions.listSources(s.id)).toHaveLength(1)
    const [book] = sessions.listSources(s.id)
    expect(sources.remove(s.id, book.fileId)).toEqual([])
  })

  it('a past paper must still be a PDF', async () => {
    const sources = new LessonSources({ sessions, library, indexer: indexer(), stat })
    await expect(
      sources.addFile('/Users/him/.docker/config.json', { pdfOnly: true })
    ).rejects.toThrow(/PDF/)
  })

  it('takes code and text files, and refuses anything else', async () => {
    const s = sessions.createSession('Loops', 'sonnet')
    const sources = new LessonSources({ sessions, library, indexer: indexer(), stat })
    const list = await sources.attach(s.id, ['/Users/him/Desktop/loops.py'])
    expect(list).toMatchObject([{ name: 'loops.py', status: 'indexed' }])
    await expect(sources.attach(s.id, ['/x/notes.docx'])).rejects.toThrow(/code or text/)
    await expect(sources.attach(s.id, ['/x/app.exe'])).rejects.toThrow(/code or text/)
  })

  it('keeps attached files from outside the library folders when the library is re-read', async () => {
    const s = sessions.createSession('Thermodynamics', 'sonnet')
    await new LessonSources({ sessions, library, indexer: indexer(), stat }).attach(s.id, [
      '/Users/him/Desktop/Worksheet.pdf'
    ])
    await indexer().runOnce()
    const files = library.listFiles()
    expect(files.map((f) => f.name).sort()).toEqual(['Book.pdf', 'Worksheet.pdf'])
    const sheet = files.find((f) => f.name === 'Worksheet.pdf')!
    expect(
      library.search('thermodynamics', 8, [sheet.id]).every((h) => h.fileId === sheet.id)
    ).toBe(true)
  })

  it('goes on without the file text when the reading is stopped part-way', async () => {
    const s = sessions.createSession('Thermodynamics', 'sonnet')
    const ix = indexer()
    const pages = (ix as unknown as { deps: { pdf: { pages: () => Promise<never[]> } } }).deps.pdf
    pages.pages = async () => {
      ix.stopReading()
      throw new Error('aborted') // what the real helper does when its signal fires
    }
    const sources = new LessonSources({ sessions, library, indexer: ix, stat })
    const list = await sources.attach(s.id, ['/Users/him/Desktop/Worksheet.pdf'])
    expect(list).toHaveLength(1)
    expect(list[0].status).not.toBe('indexed')
    expect(sessions.listSources(s.id)).toHaveLength(1)
  })
})
