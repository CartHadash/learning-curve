import { chmodSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { scanFolder } from '../../src/main/library/scan-folder'
import { LibraryIndexer, type IndexerDeps } from '../../src/main/library/indexer'
import { PdfTextError } from '../../src/main/library/pdftext'
import { LessonSources } from '../../src/main/library/lesson-sources'

let repo: LibraryRepo
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new LibraryRepo(db)
})

describe('scanFolder', () => {
  it('finds PDFs in subfolders, skipping hidden files and folders and anything else', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-scan-'))
    mkdirSync(join(dir, 'Unit 1'))
    mkdirSync(join(dir, '.hidden'))
    writeFileSync(join(dir, 'guide.PDF'), 'x')
    writeFileSync(join(dir, 'Unit 1', 'notes.pdf'), 'xx')
    writeFileSync(join(dir, 'Unit 1', 'notes.docx'), 'x')
    writeFileSync(join(dir, '.hidden', 'secret.pdf'), 'x')
    writeFileSync(join(dir, '.DS_Store'), 'x')
    const found = (await scanFolder(dir)).files
    expect(found.map((f) => f.path.slice(dir.length)).sort()).toEqual([
      '/Unit 1/notes.pdf',
      '/guide.PDF'
    ])
    expect(found.find((f) => f.path.endsWith('notes.pdf'))?.size).toBe(2)
  })
})

describe('scanFolder: a folder past the limit', () => {
  it('keeps the same files every time, in the order of their names', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-scan-'))
    for (const n of ['d', 'b', 'e', 'a', 'c']) writeFileSync(join(dir, `${n}.pdf`), 'x')
    const { files } = await scanFolder(dir, { pdf: 3, code: 0 })
    expect(files.map((f) => f.path)).toEqual(['a', 'b', 'c'].map((n) => join(dir, `${n}.pdf`)))
  })
})

describe('scanFolder: unreadable folders', () => {
  it('lists a folder that is not there as unreadable instead of as empty', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'lc-scan-')), 'unplugged')
    expect(await scanFolder(dir)).toEqual({ files: [], unreadable: [dir] })
  })

  it('a subfolder macOS refuses is listed as unreadable, and the rest is still found', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-scan-'))
    mkdirSync(join(dir, 'locked'))
    writeFileSync(join(dir, 'locked', 'hidden.pdf'), 'x')
    writeFileSync(join(dir, 'open.pdf'), 'x')
    chmodSync(join(dir, 'locked'), 0o000)
    try {
      const scan = await scanFolder(dir)
      expect(scan.files.map((f) => f.path)).toEqual([join(dir, 'open.pdf')])
      expect(scan.unreadable).toEqual([join(dir, 'locked')])
    } finally {
      chmodSync(join(dir, 'locked'), 0o755)
    }
  })

  it('with the real scan: an unplugged folder keeps its files; removing it from his list drops them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-drive-'))
    writeFileSync(join(dir, 'a.pdf'), 'x')
    mkdirSync(join(dir, 'Unit 1'))
    writeFileSync(join(dir, 'Unit 1', 'b.pdf'), 'x')
    repo.setFolders([dir])
    const pass = (): Promise<void> => new LibraryIndexer(deps({ scan: scanFolder })).runOnce()
    await pass()
    const paths = [join(dir, 'Unit 1', 'b.pdf'), join(dir, 'a.pdf')].sort()
    expect(
      repo
        .listFiles()
        .map((f) => f.path)
        .sort()
    ).toEqual(paths)

    renameSync(dir, dir + '-unplugged') // the drive goes away
    await pass()
    expect(
      repo
        .listFiles()
        .map((f) => f.path)
        .sort()
    ).toEqual(paths)

    renameSync(dir + '-unplugged', dir) // back again: nothing is read twice
    const back = deps({ scan: scanFolder })
    await new LibraryIndexer(back).runOnce()
    expect(back.reads).toEqual([])

    repo.setFolders([])
    await pass()
    expect(repo.listFiles()).toEqual([])
  })
})

describe('scanFolder: code', () => {
  it('finds his Python and notebooks too, but not other text, and skips installed packages', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-scan-'))
    for (const d of ['IA', 'node_modules', '__pycache__', 'env', 'lib/site-packages'])
      mkdirSync(join(dir, d), { recursive: true })
    writeFileSync(join(dir, 'IA', 'main.py'), 'print(1)')
    writeFileSync(join(dir, 'IA', 'week3.ipynb'), '{}')
    writeFileSync(join(dir, 'IA', 'data.csv'), 'a,b')
    writeFileSync(join(dir, 'node_modules', 'x.py'), 'x')
    writeFileSync(join(dir, '__pycache__', 'main.py'), 'x')
    writeFileSync(join(dir, 'env', 'pyvenv.cfg'), 'home = /usr/bin')
    writeFileSync(join(dir, 'env', 'tool.py'), 'x')
    writeFileSync(join(dir, 'lib/site-packages', 'numpy.py'), 'x')
    const found = (await scanFolder(dir)).files
    expect(found.map((f) => f.path.slice(dir.length)).sort()).toEqual([
      '/IA/main.py',
      '/IA/week3.ipynb'
    ])
  })
})

describe('scanFolder: limits', () => {
  it('code never crowds PDFs out of the scan, and big Python installs are skipped', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-scan-'))
    mkdirSync(join(dir, 'a_project'))
    mkdirSync(join(dir, 'anaconda3/lib/python3.11'), { recursive: true })
    mkdirSync(join(dir, 'z_papers'))
    for (const i of [1, 2, 3]) writeFileSync(join(dir, 'a_project', `m${i}.py`), 'x')
    writeFileSync(join(dir, 'anaconda3/lib/python3.11', 'os.py'), 'x')
    writeFileSync(join(dir, 'z_papers', 'p1.pdf'), 'x')
    writeFileSync(join(dir, 'z_papers', 'p2.pdf'), 'x')
    const found = (await scanFolder(dir, { pdf: 5, code: 2 })).files
    const names = found.map((f) => f.path.slice(dir.length)).sort()
    expect(names.filter((n) => n.endsWith('.pdf'))).toEqual([
      '/z_papers/p1.pdf',
      '/z_papers/p2.pdf'
    ])
    expect(names.filter((n) => n.endsWith('.py'))).toHaveLength(2)
    expect(names.some((n) => n.includes('anaconda3'))).toBe(false)
  })
})

describe('LibraryRepo search', () => {
  it('finds pages by words, with file, page and a highlighted snippet, best first', () => {
    repo.setFolders(['/lib'])
    const a = repo.upsertFile('/lib', { path: '/lib/Networks.pdf', size: 1, mtimeMs: 1 })
    const b = repo.upsertFile('/lib', { path: '/lib/Maths.pdf', size: 1, mtimeMs: 1 })
    repo.addPages(a, [
      { page: 1, text: 'Contents' },
      { page: 7, text: 'The TCP three-way handshake opens a connection between client and server.' }
    ])
    repo.addPages(b, [{ page: 3, text: 'The dot product of two vectors is a scalar.' }])
    repo.setFileIndexed(a, 2)
    repo.setFileIndexed(b, 1)

    const hits = repo.search('handshake connection', 8)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ fileId: a, name: 'Networks.pdf', page: 7 })
    expect(hits[0].snippet).toContain('«handshake»')
    expect(repo.search('vector', 8)[0]).toMatchObject({ fileId: b, page: 3 })
    // A spelling alternative followed by more words (found on his real files 2026-11-18).
    expect(repo.search('analyse an algorithm', 8)).toEqual([])
    // Stemming: a singular query finds plural text, and the other way round.
    expect(repo.search('connections', 8)[0]).toMatchObject({ fileId: a, page: 7 })
    expect(repo.readPages(a, [7, 99]).map((p) => p.page)).toEqual([7])
    expect(repo.stats()).toMatchObject({ files: 2, indexed: 2, pages: 3 })
  })
})

const found = (
  path: string,
  size = 1,
  mtimeMs = 1
): { path: string; size: number; mtimeMs: number } => ({ path, size, mtimeMs })

function deps(over: Partial<IndexerDeps> = {}): IndexerDeps & { reads: string[] } {
  const reads: string[] = []
  return {
    reads,
    repo,
    pdf: {
      info: async (file: string) => {
        if (file.includes('broken'))
          throw new PdfTextError('unreadable', 'This file is not a readable PDF.')
        return { pages: 3, outline: [] }
      },
      pages: async (file: string, from: number, to: number) => {
        reads.push(`${file}:${from}-${to}`)
        return Array.from({ length: to - from + 1 }, (_, i) => ({
          page: from + i,
          text: `${file} page ${from + i} entropy and information theory`
        }))
      },
      ocr: async (file: string, from: number, to: number, _signal?: AbortSignal, mode?: string) => {
        reads.push(`ocr:${file}:${from}-${to}${mode === 'fast' ? '' : ':' + String(mode)}`)
        return Array.from({ length: to - from + 1 }, (_, i) => ({
          page: from + i,
          text: `photosynthesis on scanned page ${from + i}`
        }))
      }
    },
    scan: async () => ({ files: [found('/lib/a.pdf'), found('/lib/broken.pdf')], unreadable: [] }),
    power: { paused: () => null },
    emit: () => undefined,
    chunkPages: 2,
    rest: async () => undefined,
    ...over
  }
}

describe('LibraryIndexer', () => {
  it('indexes each PDF in chunks of pages, records unreadable files, and skips unchanged files next time', async () => {
    repo.setFolders(['/lib'])
    const d = deps()
    await new LibraryIndexer(d).runOnce()
    expect(d.reads).toEqual(['/lib/a.pdf:1-2', '/lib/a.pdf:3-3'])
    expect(repo.search('entropy', 8)).toHaveLength(3)
    const broken = repo.listFiles().find((f) => f.path.endsWith('broken.pdf'))
    expect(broken).toMatchObject({ status: 'error', error: 'This file is not a readable PDF.' })

    const again = deps()
    await new LibraryIndexer(again).runOnce()
    expect(again.reads).toEqual([])
  })

  it('removes files that disappeared from the folder', async () => {
    repo.setFolders(['/lib'])
    await new LibraryIndexer(deps()).runOnce()
    await new LibraryIndexer(
      deps({ scan: async () => ({ files: [found('/lib/broken.pdf')], unreadable: [] }) })
    ).runOnce()
    expect(repo.listFiles().map((f) => f.path)).toEqual(['/lib/broken.pdf'])
    expect(repo.search('entropy', 8)).toEqual([])
  })

  it("keeps a folder's files while the folder cannot be read, and removes them once it is gone from his list", async () => {
    repo.setFolders(['/lib'])
    await new LibraryIndexer(deps()).runOnce()
    const offline = deps({ scan: async () => ({ files: [], unreadable: ['/lib'] }) })
    await new LibraryIndexer(offline).runOnce()
    expect(
      repo
        .listFiles()
        .map((f) => f.path)
        .sort()
    ).toEqual(['/lib/a.pdf', '/lib/broken.pdf'])
    expect(repo.search('entropy', 8)).not.toEqual([])
  })

  it('waits instead of reading while on battery, and reports why', async () => {
    repo.setFolders(['/lib'])
    const states: string[] = []
    let checks = 0
    const d = deps({
      power: { paused: () => (checks++ < 2 ? 'battery' : null) },
      emit: (s) => states.push(s.state)
    })
    await new LibraryIndexer(d).runOnce()
    expect(states).toContain('paused-battery')
    expect(d.reads.length).toBeGreaterThan(0) // carried on once back on power
  })

  it('says when Low Power Mode is the reason, and reads anyway when he presses Read now', async () => {
    repo.setFolders(['/lib'])
    const states: string[] = []
    let indexer: LibraryIndexer | null = null
    const d = deps({
      power: { paused: async () => 'low-power' as const },
      emit: (s) => states.push(s.state),
      // While paused, the first rest is when he presses Read now.
      rest: async () => indexer?.readNow()
    })
    indexer = new LibraryIndexer(d)
    await indexer.runOnce()
    expect(states).toContain('paused-low-power')
    expect(d.reads.length).toBeGreaterThan(0)
    expect(states.at(-1)).toBe('idle')
  })
})

describe('LibraryIndexer: code files', () => {
  it('never sends a short code file to text recognition', async () => {
    repo.setFolders(['/lib'])
    const d = deps({ scan: async () => ({ files: [found('/lib/tiny.py')], unreadable: [] }) })
    d.pdf.info = async () => ({ pages: 1, outline: [] })
    d.pdf.pages = async () => [{ page: 1, text: '1 | x = 1' }]
    await new LibraryIndexer(d).runOnce()
    expect(d.reads.filter((r) => r.startsWith('ocr'))).toEqual([])
    expect(repo.stats()).toMatchObject({ indexed: 1, scansPending: 0 })
  })
})

describe('LibraryIndexer: scanned pages and chapter maps', () => {
  /** A book whose page 2 is a picture of a page (no text), and whose page 3 is nearly empty. */
  const scannedPages = async (
    _file: string,
    from: number,
    to: number
  ): Promise<Array<{ page: number; text: string }>> =>
    Array.from({ length: to - from + 1 }, (_, i) => {
      const page = from + i
      const text =
        page === 2 ? '' : page === 3 ? '  14  ' : `Page ${page} has plenty of ordinary text on it.`
      return { page, text }
    })

  it('reads pages with no text by OCR after every file has its text, and makes them searchable', async () => {
    repo.setFolders(['/lib'])
    const d = deps({ scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }) })
    d.pdf.pages = async (file, from, to) => {
      d.reads.push(`${file}:${from}-${to}`)
      return scannedPages(file, from, to)
    }
    await new LibraryIndexer(d).runOnce()
    expect(d.reads).toEqual(['/lib/a.pdf:1-2', '/lib/a.pdf:3-3', 'ocr:/lib/a.pdf:2-3'])
    const [file] = repo.listFiles()
    expect(repo.search('photosynthesis', 8).map((h) => h.page)).toEqual([2, 3])
    expect(repo.readPages(file.id, [1, 2])).toEqual([
      { page: 1, text: 'Page 1 has plenty of ordinary text on it.', scanned: false },
      { page: 2, text: 'photosynthesis on scanned page 2', scanned: true }
    ])
    expect(repo.stats()).toMatchObject({ scansPending: 0, scansDone: 2 })

    // Nothing is read again next time, OCR included.
    const again = deps({ scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }) })
    await new LibraryIndexer(again).runOnce()
    expect(again.reads).toEqual([])
  })

  it('marks scanned pages it could not read, instead of trying them forever', async () => {
    repo.setFolders(['/lib'])
    const d = deps({ scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }) })
    d.pdf.pages = scannedPages
    d.pdf.ocr = async () => {
      throw new PdfTextError('timeout', 'Reading this PDF took too long.')
    }
    await new LibraryIndexer(d).runOnce()
    expect(repo.stats()).toMatchObject({ scansPending: 0, scansDone: 0 })
    expect(repo.nextScanRun(4)).toBeNull()
  })

  it('keeps the PDF bookmarks as the chapter map', async () => {
    repo.setFolders(['/lib'])
    const outline = [{ title: 'Algorithms', page: 2, depth: 0 }]
    const d = deps({ scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }) })
    d.pdf.info = async () => ({ pages: 3, outline })
    await new LibraryIndexer(d).runOnce()
    expect(repo.getOutline(repo.listFiles()[0].id)).toEqual({ outline, source: 'bookmarks' })
  })

  it('builds a chapter map from the printed contents page when there are no bookmarks', async () => {
    repo.setFolders(['/lib'])
    const text = new Map<number, string>([
      [1, 'Contents\n1 Algorithms 1\n2 Networks 3\n3 Databases 5'],
      [2, 'Preface: why this book was written and how to use it in class.'],
      [3, '1 Algorithms\nAn algorithm is a finite sequence of well-defined steps.'],
      [4, 'More about algorithms and how to trace them carefully by hand.'],
      [5, '2 Networks\nA network connects devices so that they can share data.'],
      [6, 'More about networks, protocols and the layers of the TCP/IP model.'],
      [7, '3 Databases\nA database stores data so that it can be found again.']
    ])
    const d = deps({ scan: async () => ({ files: [found('/lib/book.pdf')], unreadable: [] }) })
    d.pdf.info = async () => ({ pages: 7, outline: [] })
    d.pdf.pages = async (_f, from, to) =>
      Array.from({ length: to - from + 1 }, (_, i) => ({
        page: from + i,
        text: text.get(from + i) ?? ''
      }))
    await new LibraryIndexer(d).runOnce()
    expect(repo.getOutline(repo.listFiles()[0].id)).toEqual({
      outline: [
        { title: '1 Algorithms', page: 3, depth: 0 },
        { title: '2 Networks', page: 5, depth: 0 },
        { title: '3 Databases', page: 7, depth: 0 }
      ],
      source: 'contents'
    })
  })
})

describe('LibraryIndexer: stopping', () => {
  /** A promise whose resolution the test controls. */
  const gate = (): { wait: Promise<void>; open: () => void } => {
    let open!: () => void
    const wait = new Promise<void>((r) => (open = r))
    return { wait, open }
  }
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
  const until = async (f: () => boolean): Promise<void> => {
    for (let i = 0; i < 200 && !f(); i++) await tick()
  }

  it('stops a pass in the middle of a file, goes idle, and reads that file in full next time', async () => {
    repo.setFolders(['/lib'])
    const g = gate()
    const emitted: Array<{ state: string; current?: string }> = []
    let hold = true
    const d = deps({
      scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }),
      emit: (s) => emitted.push({ state: s.state, current: s.current })
    })
    const pages = d.pdf.pages
    d.pdf.pages = async (f, from, to, sig) => {
      if (hold) {
        hold = false
        d.reads.push('waiting')
        await g.wait
      }
      return pages(f, from, to, sig)
    }
    const indexer = new LibraryIndexer(d)
    indexer.start()
    await until(() => d.reads.includes('waiting'))
    indexer.stopReading()
    expect(emitted.at(-1)).toEqual({ state: 'idle', current: undefined })
    g.open()
    await tick()
    await tick()
    expect(emitted.at(-1)).toEqual({ state: 'idle', current: undefined })
    expect(repo.listFiles()[0].status).not.toBe('indexed')

    indexer.start()
    await until(() => repo.listFiles()[0].status === 'indexed')
    expect(repo.stats()).toMatchObject({ indexed: 1, pages: 3 })
  })

  it('stops OCR of scanned pages and carries on later', async () => {
    repo.setFolders(['/lib'])
    const g = gate()
    const d = deps({ scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }) })
    d.pdf.pages = async (_f, from, to) =>
      Array.from({ length: to - from + 1 }, (_, i) => ({ page: from + i, text: '' }))
    let first = true
    d.pdf.ocr = async (_f, from, to, signal) => {
      d.reads.push('ocr')
      if (first) {
        first = false
        await g.wait
        if (signal?.aborted) throw new Error('aborted')
      }
      return Array.from({ length: to - from + 1 }, (_, i) => ({
        page: from + i,
        text: 'scan text'
      }))
    }
    const states: string[] = []
    d.emit = (s) => states.push(s.state)
    const indexer = new LibraryIndexer(d)
    indexer.start()
    await until(() => d.reads.includes('ocr'))
    indexer.stopReading()
    g.open()
    await tick()
    await tick()
    expect(states.at(-1)).toBe('idle')
    expect(repo.stats().scansPending).toBeGreaterThan(0)

    indexer.start()
    await until(() => repo.stats().scansPending === 0)
    expect(repo.stats()).toMatchObject({ scansPending: 0, scansDone: 3 })
  })

  it('ends a pass with nothing to read idle, even while the Mac is paused for power', async () => {
    const seen: Array<{ state: string; current?: string }> = []
    const d = deps({
      power: { paused: async () => 'low-power' as const },
      emit: (s) => seen.push({ state: s.state, current: s.current }),
      rest: () => new Promise<void>(() => undefined) // a wait would hang the test
    })
    await new LibraryIndexer(d).runOnce() // no folders: nothing to read
    expect(seen.map((s) => s.state).filter((x) => x.startsWith('paused'))).toEqual([])
    expect(seen.at(-1)).toEqual({ state: 'idle', current: undefined })
  })

  it('names the file it is waiting to read, not the one that just finished', async () => {
    repo.setFolders(['/lib'])
    const seen: Array<{ state: string; current?: string }> = []
    let n = 0
    const d = deps({
      power: { paused: () => (n++ % 2 === 0 ? 'battery' : null) },
      emit: (s) => seen.push({ state: s.state, current: s.current })
    })
    await new LibraryIndexer(d).runOnce()
    const named = seen
      .filter((s) => s.state === 'paused-battery')
      .map((s) => s.current)
      .filter((c, i, all) => i === 0 || c !== all[i - 1])
    expect(named.slice(0, 2)).toEqual(['a.pdf', 'broken.pdf'])
  })

  it('does not leave an abort listener behind after each wait for power', async () => {
    repo.setFolders(['/lib'])
    const ctl = new AbortController()
    const add = vi.spyOn(ctl.signal, 'addEventListener')
    const remove = vi.spyOn(ctl.signal, 'removeEventListener')
    let n = 0
    const indexer = new LibraryIndexer(
      deps({ power: { paused: () => (n++ < 3 ? 'battery' : null) } })
    )
    // @ts-expect-error private: the wait is what leaks
    await indexer.waitForGoodConditions(async () => undefined, ctl.signal)
    expect(add.mock.calls.length).toBe(3)
    expect(remove.mock.calls.length).toBe(add.mock.calls.length)
  })

  it('stops a pass that is waiting for power, and goes idle', async () => {
    repo.setFolders(['/lib'])
    const states: string[] = []
    const d = deps({
      power: { paused: () => 'battery' as const },
      emit: (s) => states.push(s.state),
      rest: () => new Promise<void>(() => undefined) // never ends by itself
    })
    const indexer = new LibraryIndexer(d)
    indexer.start()
    await until(() => states.includes('paused-battery'))
    indexer.stopReading()
    await tick()
    await tick()
    expect(states.at(-1)).toBe('idle')
    expect(d.reads).toEqual([])
  })

  it('stops a read for a lesson attachment, leaving the file unread', async () => {
    const g = gate()
    const d = deps()
    d.pdf.pages = async () => {
      d.reads.push('waiting')
      await g.wait
      return []
    }
    const id = repo.upsertFile('', { path: '/x/notes.pdf', size: 1, mtimeMs: 1 })
    const indexer = new LibraryIndexer(d)
    const done = indexer.indexNow(id)
    await until(() => d.reads.includes('waiting'))
    indexer.stopReading()
    g.open()
    await done
    expect(repo.getFile(id)?.status).not.toBe('indexed')
    expect(indexer.status()).toMatchObject({ state: 'idle', current: undefined })
  })

  it('reports an attachment read in the status', async () => {
    const emitted: Array<{ state: string; current?: string }> = []
    const d = deps({ emit: (s) => emitted.push({ state: s.state, current: s.current }) })
    const id = repo.upsertFile('', { path: '/x/notes.pdf', size: 1, mtimeMs: 1 })
    const indexer = new LibraryIndexer(d)
    await indexer.indexNow(id)
    expect(emitted[0]).toEqual({ state: 'indexing', current: 'notes.pdf' })
    expect(emitted.at(-1)).toEqual({ state: 'idle', current: undefined })
    expect(repo.getFile(id)?.status).toBe('indexed')
  })

  it('never leaves a stale status when an attachment read ends after the pass', async () => {
    repo.setFolders(['/lib'])
    const gA = gate()
    const gB = gate()
    const d = deps({ scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }) })
    const pages = d.pdf.pages
    d.pdf.pages = async (f, from, to, sig) => {
      d.reads.push(`wait:${f}`)
      await (f.includes('a.pdf') ? gA : gB).wait
      return pages(f, from, to, sig)
    }
    const indexer = new LibraryIndexer(d)
    indexer.start()
    await until(() => d.reads.includes('wait:/lib/a.pdf'))
    const id = repo.upsertFile('', { path: '/x/b.pdf', size: 1, mtimeMs: 1 })
    const done = indexer.indexNow(id)
    await until(() => d.reads.includes('wait:/x/b.pdf'))
    gA.open()
    await until(() => !indexer['passing'])
    gB.open()
    await done
    expect(indexer.status()).toMatchObject({ state: 'idle', current: undefined })
  })

  it('shows the pass again when an attachment read ends while the pass goes on', async () => {
    repo.setFolders(['/lib'])
    const gA = gate()
    const d = deps({ scan: async () => ({ files: [found('/lib/a.pdf')], unreadable: [] }) })
    const pages = d.pdf.pages
    d.pdf.pages = async (f, from, to, sig) => {
      if (f.includes('a.pdf')) {
        d.reads.push('wait:a')
        await gA.wait
      }
      return pages(f, from, to, sig)
    }
    const indexer = new LibraryIndexer(d)
    indexer.start()
    await until(() => d.reads.includes('wait:a'))
    const id = repo.upsertFile('', { path: '/x/b.pdf', size: 1, mtimeMs: 1 })
    await indexer.indexNow(id)
    expect(indexer.status()).toMatchObject({ state: 'indexing', current: 'a.pdf' })
    gA.open()
    await until(() => !indexer['passing'])
    expect(indexer.status()).toMatchObject({ state: 'idle', current: undefined })
  })

  it('stays shut after quitting, but reads again after a Stop', async () => {
    repo.setFolders(['/lib'])
    const d = deps()
    const info = d.pdf.info
    let infos = 0
    d.pdf.info = async (f, s) => {
      infos++
      return info(f, s)
    }
    const indexer = new LibraryIndexer(d)
    indexer.stopReading()
    await indexer.runOnce()
    expect(infos).toBeGreaterThan(0)
    infos = 0
    const id = repo.upsertFile('', { path: '/x/n.pdf', size: 1, mtimeMs: 1 })
    indexer.stop()
    indexer.start()
    indexer.readNow()
    await indexer.indexNow(id)
    await indexer.runOnce()
    await tick()
    expect(infos).toBe(0)
  })
})

describe('LessonSources.addFileQueued and LibraryIndexer.whenIndexed', () => {
  const stat = async (): Promise<{ size: number; mtimeMs: number }> => ({ size: 1, mtimeMs: 1 })
  const noSessions = {} as ConstructorParameters<typeof LessonSources>[0]['sessions']

  it('addFileQueued returns before the file is read', async () => {
    let open!: () => void
    const gate = new Promise<void>((r) => (open = r))
    const d = deps({
      pdf: {
        ...deps().pdf,
        info: async () => {
          await gate
          return { pages: 3, outline: [] }
        }
      }
    })
    const indexer = new LibraryIndexer(d)
    const sources = new LessonSources({ sessions: noSessions, library: repo, indexer, stat })
    const id = await sources.addFileQueued('/Users/someone/Pack.pdf')
    expect(repo.getFile(id)?.status).toBe('pending')
    open()
    await indexer.whenIndexed(id)
    expect(repo.getFile(id)).toMatchObject({ status: 'indexed', pages: 3 })
  })

  it('whenIndexed resolves after indexing, and at once for a read file', async () => {
    const indexer = new LibraryIndexer(deps())
    const sources = new LessonSources({ sessions: noSessions, library: repo, indexer, stat })
    const id = await sources.addFileQueued('/Users/someone/Notes.pdf')
    await indexer.whenIndexed(id)
    expect(repo.search('entropy', 8).length).toBeGreaterThan(0)
    await expect(indexer.whenIndexed(id)).resolves.toBeUndefined()
  })

  it('whenIndexed rejects for an unreadable file', async () => {
    const indexer = new LibraryIndexer(deps())
    const sources = new LessonSources({ sessions: noSessions, library: repo, indexer, stat })
    const id = await sources.addFileQueued('/Users/someone/broken.pdf')
    await expect(indexer.whenIndexed(id)).rejects.toThrow('This file is not a readable PDF.')
    await expect(indexer.whenIndexed(id)).rejects.toThrow('This file is not a readable PDF.')
  })

  it('whenIndexed waits for a file queued again after an error (a retry)', async () => {
    let fail = true
    const d = deps()
    const indexer = new LibraryIndexer({
      ...d,
      pdf: {
        ...d.pdf,
        info: async (path, signal) => {
          if (fail) throw new Error('made-up read failure')
          return d.pdf.info(path, signal)
        }
      }
    })
    const sources = new LessonSources({ sessions: noSessions, library: repo, indexer, stat })
    const id = await sources.addFileQueued('/Users/someone/Notes.pdf')
    await expect(indexer.whenIndexed(id)).rejects.toThrow()
    fail = false
    indexer.enqueue(id)
    await expect(indexer.whenIndexed(id)).resolves.toBeUndefined()
  })
})
