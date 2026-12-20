import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
const picked = vi.hoisted(() => ({ paths: [] as string[] }))
// A made-up folder of his files and a made-up app data folder, filled in below.
const dirs = vi.hoisted(() => ({ made: '', userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => dirs.userData },
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  },
  dialog: {
    showOpenDialog: async () => ({ canceled: !picked.paths.length, filePaths: picked.paths })
  }
}))

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { registerPipelineHandlers } from '../../src/main/pipeline/pipeline-ipc'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { dbSettings } from '../../src/main/language/language-start'
import { FileJobsRepo } from '../../src/main/db/file-jobs-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { PapersRepo } from '../../src/main/db/papers-repo'
import type { FileJob } from '../../src/core/pipeline/types'

dirs.made = realpathSync(mkdtempSync(join(tmpdir(), 'lc-pipe-made-')))
dirs.userData = realpathSync(mkdtempSync(join(tmpdir(), 'lc-pipe-data-')))
const made = (name: string): string => join(dirs.made, name)
for (const name of ['a.pdf', 'b.pdf', 'notes.py', 'a.exe', 'a']) writeFileSync(made(name), 'x')
for (let i = 0; i < 101; i++) writeFileSync(made(`${i}.pdf`), 'x')
const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)
let db: Db
let jobs: FileJobsRepo
let library: LibraryRepo
const pipeline = {
  add: vi.fn(async (paths: string[]): Promise<FileJob[]> => paths.map(() => ({}) as FileJob)),
  set: vi.fn(() => ({}) as FileJob),
  approve: vi.fn(),
  retry: vi.fn()
}
const history = { run: vi.fn((text: string) => ({ matched: text.length, uses: 0, unmatched: [] })) }

beforeEach(() => {
  handlers.clear()
  vi.clearAllMocks()
  db = openDatabase(':memory:')
  migrate(db)
  jobs = new FileJobsRepo(db)
  library = new LibraryRepo(db)
  registerPipelineHandlers({
    pipeline,
    jobs,
    library,
    subjectName: (id) => (id === 'made-up' ? 'Made-up subject' : null),
    questionsIn: () => 0,
    sectionsIn: () => 0,
    history,
    settings: dbSettings(db)
  })
  picked.paths = []
})

describe('pipeline IPC', () => {
  it('the vision model for slides is on by default, and he can turn it off and on', async () => {
    expect(await call('pipeline:vision')).toBe(true)
    expect(await call('pipeline:set-vision', { on: false })).toBe(false)
    expect(await call('pipeline:vision')).toBe(false)
    expect(await call('pipeline:set-vision', { on: true })).toBe(true)
    await expect(call('pipeline:set-vision', { on: 'yes' })).rejects.toThrow()
  })

  it('adds up to 100 paths and rejects more, or bad ones', async () => {
    await call('pipeline:add', { paths: [made('a.pdf'), made('b.pdf')] })
    expect(pipeline.add).toHaveBeenCalledWith([made('a.pdf'), made('b.pdf')])
    const many = Array.from({ length: 101 }, (_, i) => made(`${i}.pdf`))
    await expect(call('pipeline:add', { paths: many })).rejects.toThrow()
    await expect(call('pipeline:add', { paths: [] })).rejects.toThrow()
    await expect(call('pipeline:add', { paths: [3] })).rejects.toThrow()
    expect(pipeline.add).toHaveBeenCalledTimes(1)
  })

  it('lists jobs with the file name, pages and subject name', async () => {
    const id = library.upsertFile('', { path: '/made/Pack one.pdf', size: 1, mtimeMs: 1 })
    library.setFileIndexed(id, 12)
    jobs.upsert(id, { kind: 'bank', subjectId: 'made-up', stage: 'split' })
    expect(await call('pipeline:list')).toMatchObject([
      { fileId: id, name: 'Pack one.pdf', pages: 12, subjectName: 'Made-up subject', kind: 'bank' }
    ])
  })

  it('marks a file whose original is gone as missing, and lists when it was added', async () => {
    const here = library.upsertFile('', { path: made('a.pdf'), size: 1, mtimeMs: 1 })
    library.setFileIndexed(here, 3)
    jobs.upsert(here, { stage: 'done' })
    const gone = library.upsertFile('', { path: made('deleted.pdf'), size: 1, mtimeMs: 1 })
    library.setFileIndexed(gone, 3)
    jobs.upsert(gone, { stage: 'done' })
    const rows = (await call('pipeline:list')) as Array<{ fileId: number; missing: boolean }>
    expect(rows.find((r) => r.fileId === here)).toMatchObject({ missing: false })
    expect(rows.find((r) => r.fileId === gone)).toMatchObject({ missing: true })
    expect(
      rows.every((r) => !Number.isNaN(Date.parse((r as never as { addedAt: string }).addedAt)))
    ).toBe(true)
  })

  it('removes a file from the library, but leaves one that is still being read', async () => {
    const done = library.upsertFile('', { path: made('a.pdf'), size: 1, mtimeMs: 1 })
    jobs.upsert(done, { stage: 'done' })
    const busy = library.upsertFile('', { path: made('b.pdf'), size: 1, mtimeMs: 1 })
    jobs.upsert(busy, { stage: 'split' })
    await expect(call('pipeline:remove', { fileId: busy })).rejects.toThrow('still being read')
    expect(library.getFile(busy)).not.toBeNull()
    await call('pipeline:remove', { fileId: done })
    expect(library.getFile(done)).toBeNull()
    expect(jobs.get(done)).toBeNull()
    // The original is still on his Mac.
    expect(existsSync(made('a.pdf'))).toBe(true)
    await expect(call('pipeline:remove', {})).rejects.toThrow()
    await expect(call('pipeline:remove', { fileId: 'x' })).rejects.toThrow()
  })

  it('set checks the kind, subject and scheme', async () => {
    await call('pipeline:set', { fileId: 4, kind: 'bank', subjectId: 'made-up' })
    expect(pipeline.set).toHaveBeenCalledWith(4, { kind: 'bank', subjectId: 'made-up' })
    await call('pipeline:set', { fileId: 4, schemeFileId: null })
    expect(pipeline.set).toHaveBeenLastCalledWith(4, { schemeFileId: null })
    await expect(call('pipeline:set', { fileId: 4, kind: 'novel' })).rejects.toThrow()
    await expect(call('pipeline:set', { fileId: '4', kind: 'bank' })).rejects.toThrow()
    await expect(call('pipeline:set', { fileId: 4, subjectId: 7 })).rejects.toThrow()
    expect(pipeline.set).toHaveBeenCalledTimes(2)
  })

  it('add takes only absolute paths to files a lesson can read', async () => {
    await expect(call('pipeline:add', { paths: ['made/a.pdf'] })).rejects.toThrow()
    await expect(call('pipeline:add', { paths: [made('a.exe')] })).rejects.toThrow()
    await expect(call('pipeline:add', { paths: [made('a')] })).rejects.toThrow()
    await expect(call('pipeline:add', { paths: [made('missing.pdf')] })).rejects.toThrow()
    expect(pipeline.add).not.toHaveBeenCalled()
    await call('pipeline:add', { paths: [made('notes.py')] })
    expect(pipeline.add).toHaveBeenCalledWith([made('notes.py')])
  })

  it('add refuses hidden folders, the app data and links into them (picked-path.ts)', async () => {
    mkdirSync(made('.ssh'))
    writeFileSync(made('.ssh/key.txt'), 'secret')
    writeFileSync(join(dirs.userData, 'notes.txt'), 'secret')
    symlinkSync(join(dirs.userData, 'notes.txt'), made('link.txt'))
    for (const path of [made('.ssh/key.txt'), join(dirs.userData, 'notes.txt'), made('link.txt')])
      await expect(call('pipeline:add', { paths: [path] })).rejects.toThrow()
    expect(pipeline.add).not.toHaveBeenCalled()
  })

  it('set rejects an unknown subject and a markscheme that is missing or the file itself', async () => {
    const paper = library.upsertFile('', { path: '/made/Paper.pdf', size: 1, mtimeMs: 1 })
    const scheme = library.upsertFile('', { path: '/made/Scheme.pdf', size: 1, mtimeMs: 1 })
    await expect(call('pipeline:set', { fileId: paper, subjectId: 'no-such' })).rejects.toThrow()
    await expect(call('pipeline:set', { fileId: paper, schemeFileId: 999 })).rejects.toThrow()
    await expect(call('pipeline:set', { fileId: paper, schemeFileId: paper })).rejects.toThrow()
    expect(pipeline.set).not.toHaveBeenCalled()
    await call('pipeline:set', { fileId: paper, schemeFileId: scheme })
    expect(pipeline.set).toHaveBeenCalledWith(paper, { schemeFileId: scheme })
  })

  it('approve and retry need a file id', async () => {
    await call('pipeline:approve', { fileId: 2 })
    await call('pipeline:retry', { fileId: 3 })
    expect(pipeline.approve).toHaveBeenCalledWith(2)
    expect(pipeline.retry).toHaveBeenCalledWith(3)
    await expect(call('pipeline:approve', {})).rejects.toThrow()
  })
})

describe('PapersRepo.unseenQuestions', () => {
  it('bank questions without parts are offered too, now papers retype them', () => {
    const papers = new PapersRepo(db)
    const fileId = library.upsertFile('', { path: '/made/Pack.pdf', size: 1, mtimeMs: 1 })
    jobs.upsert(fileId, { kind: 'bank', stage: 'done' })
    const past = papers.addPastPaper({
      fileId,
      subject: 'Made-up subject',
      paper: 'Pack',
      session: '',
      kind: 'bank'
    })
    const q = {
      pages: [1, 1] as [number, number],
      topic: 'T1',
      commandTerms: [],
      marks: 4,
      text: 'A made-up question.',
      schemeSource: null,
      needsCheck: false
    }
    papers.addPastQuestions(past.id, [
      { ...q, number: '1', parts: [] },
      {
        ...q,
        number: '2',
        parts: [{ label: 'a', prompt: 'Find x.', marks: 4, kind: 'math' as const, scheme: [] }]
      }
    ])
    expect(papers.unseenQuestions('Made-up subject').map((x) => x.number)).toEqual(['1', '2'])
  })

  it('imports the history file he picks, and nothing when he cancels', async () => {
    expect(await call('pipeline:import-history')).toBeNull()
    expect(history.run).not.toHaveBeenCalled()
    const dir = mkdtempSync(join(tmpdir(), 'lc-history-'))
    picked.paths = [join(dir, 'made-up history.csv')]
    writeFileSync(picked.paths[0], 'pack_file,pack_page\nMade-up pack,1\n')
    expect(await call('pipeline:import-history')).toMatchObject({ uses: 0, unmatched: [] })
    expect(history.run).toHaveBeenCalledWith('pack_file,pack_page\nMade-up pack,1\n')
  })
})
