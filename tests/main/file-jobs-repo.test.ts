import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { FileJobsRepo } from '../../src/main/db/file-jobs-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'

let jobs: FileJobsRepo
let fileA: number
let fileB: number
let fileC: number

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  jobs = new FileJobsRepo(db)
  const lib = new LibraryRepo(db)
  fileA = lib.upsertFile('/lib', { path: '/lib/Pack one.pdf', size: 1, mtimeMs: 1 })
  fileB = lib.upsertFile('/lib', { path: '/lib/Pack two.pdf', size: 1, mtimeMs: 1 })
  fileC = lib.upsertFile('/lib', { path: '/lib/Pack three.pdf', size: 1, mtimeMs: 1 })
})

describe('FileJobsRepo', () => {
  it('upsert creates then patches', async () => {
    const made = jobs.upsert(fileA, { kind: 'bank', stage: 'read' })
    expect(made).toMatchObject({
      fileId: fileA,
      subjectId: null,
      kind: 'bank',
      kindChosen: false,
      stage: 'read',
      done: 0,
      total: 0,
      error: null,
      schemeFileId: null,
      pastPaperId: null,
      unsplitPages: [],
      unlabelled: 0,
      estimate: null
    })
    await new Promise((r) => setTimeout(r, 5))
    const patched = jobs.upsert(fileA, { stage: 'split', done: 3, total: 10 })
    expect(patched).toMatchObject({ kind: 'bank', stage: 'split', done: 3, total: 10 })
    expect(patched.updatedAt).not.toBe(made.updatedAt)
    expect(jobs.get(fileA)).toEqual(patched)
  })

  it('unfinished excludes done, failed and waiting', () => {
    jobs.upsert(fileA, { kind: 'paper', stage: 'label' })
    jobs.upsert(fileB, { kind: 'paper', stage: 'done' })
    jobs.upsert(fileC, { kind: 'paper', stage: 'waiting' })
    expect(jobs.unfinished().map((j) => j.fileId)).toEqual([fileA])
    jobs.upsert(fileA, { stage: 'failed', error: 'broke' })
    expect(jobs.unfinished()).toEqual([])
    expect(jobs.list()).toHaveLength(3)
  })

  it('remove deletes', () => {
    jobs.upsert(fileA, { kind: 'other', stage: 'read' })
    jobs.remove(fileA)
    expect(jobs.get(fileA)).toBeNull()
  })

  it('JSON fields round-trip', () => {
    jobs.upsert(fileA, {
      kind: 'bank',
      stage: 'label',
      unsplitPages: [3, 7],
      estimate: { requests: 2, chars: 1200 },
      kindChosen: true
    })
    const j = jobs.get(fileA)!
    expect(j.unsplitPages).toEqual([3, 7])
    expect(j.estimate).toEqual({ requests: 2, chars: 1200 })
    expect(j.kindChosen).toBe(true)
  })
})
