import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { registerPipelineHandlers } from '../../src/main/pipeline/pipeline-ipc'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { FileJobsRepo } from '../../src/main/db/file-jobs-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { PapersRepo } from '../../src/main/db/papers-repo'
import type { FileJob } from '../../src/core/pipeline/types'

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
    questionsIn: () => 0
  })
})

describe('pipeline IPC', () => {
  it('adds up to 100 paths and rejects more, or bad ones', async () => {
    await call('pipeline:add', { paths: ['/made/a.pdf', '/made/b.pdf'] })
    expect(pipeline.add).toHaveBeenCalledWith(['/made/a.pdf', '/made/b.pdf'])
    const many = Array.from({ length: 101 }, (_, i) => `/made/${i}.pdf`)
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
    await expect(call('pipeline:add', { paths: ['/made/a.exe'] })).rejects.toThrow()
    await expect(call('pipeline:add', { paths: ['/made/a'] })).rejects.toThrow()
    expect(pipeline.add).not.toHaveBeenCalled()
    await call('pipeline:add', { paths: ['/made/notes.py'] })
    expect(pipeline.add).toHaveBeenCalledWith(['/made/notes.py'])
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
})
