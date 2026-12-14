import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { FileJobsRepo } from '../../src/main/db/file-jobs-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { FilePipeline } from '../../src/main/pipeline/file-pipeline'
import type { Labeller } from '../../src/main/pipeline/labeller'
import type { LabelItem, TopicRef } from '../../src/core/pipeline/labels'

/** Made-up pages: a pack with `n` bar questions, two to a page, under two made-up topics. */
function pack(n: number, extraPage = false): string[] {
  const pages: string[] = ['Contents of a made-up pack']
  const question = (i: number): string => {
    const topic = i % 2 ? 'T1 Made-up sequences' : 'T2 Made-up functions'
    return [
      `Q${i} Nov 2019 · SL · Question ${i} ${topic} — Part ${i}`,
      `A made-up question number ${i} about ${i % 2 ? 'sequences' : 'functions'}.`,
      '(a) Find something. [2]',
      '(b) Find more. [3]',
      '5 marks'
    ].join('\n')
  }
  for (let i = 1; i <= n; i += 2) {
    pages.push([question(i), ...(i + 1 <= n ? [question(i + 1)] : [])].join('\n'))
    if (extraPage && i === 1) pages.push('A stray made-up page with notes that belong to nothing.')
  }
  return pages
}

const scheme = (n: number): string[] =>
  Array.from({ length: n }, (_, i) =>
    [`Q${i + 1} Nov 2019 · SL · Question ${i + 1}`, `Made-up answer ${i + 1}. A1`].join('\n')
  )

let db: Db
let library: LibraryRepo
let papers: PapersRepo
let jobs: FileJobsRepo
let files: Map<string, string[]>
let labelCalls: LabelItem[][]
let failOnce: boolean
/** While set, the labeller waits on it (to act in the middle of labelling). */
let gate: Promise<void> | null

const TOPICS: TopicRef[] = [
  { code: 'T1', name: 'Sequences' },
  { code: 'T2', name: 'Functions' }
]

const labeller: Labeller = {
  name: 'paid',
  async label(items) {
    if (failOnce) {
      failOnce = false
      throw new Error('made-up network trouble')
    }
    labelCalls.push(items)
    if (gate) await gate
    return new Map(items.map((i) => [i.id, /sequences/i.test(i.snippet) ? 'T1' : 'T2']))
  }
}

function pipeline(
  askAbove?: number,
  extra: Partial<ConstructorParameters<typeof FilePipeline>[0]> = {}
): FilePipeline {
  return new FilePipeline({
    jobs,
    papers,
    library,
    sources: {
      addFileQueued: async (path) => {
        const id = library.upsertFile('', { path, size: 1, mtimeMs: 1 })
        const pages = files.get(path) ?? []
        library.addPages(
          id,
          pages.map((text, i) => ({ page: i + 1, text }))
        )
        library.setFileIndexed(id, pages.length)
        return id
      },
      whenIndexed: async () => undefined,
      enqueue: () => undefined
    },
    subjects: {
      matchSubject: (text) => (/maths/i.test(text) ? 'maths-made-up' : null),
      topics: (id) => (id === 'maths-made-up' || id === 'other-made-up' ? TOPICS : []),
      name: (id) => (id === 'maths-made-up' ? 'Maths made up' : 'Other made up')
    },
    labeller,
    emit: () => undefined,
    now: () => '2026-01-01T00:00:00.000Z',
    askAbove,
    ...extra
  })
}

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  library = new LibraryRepo(db)
  papers = new PapersRepo(db)
  jobs = new FileJobsRepo(db)
  files = new Map()
  labelCalls = []
  failOnce = false
  gate = null
})

describe('FilePipeline', () => {
  it('bank file: split, labelled by hint groups, done', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    const p = pipeline()
    const [job] = await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    const done = p.progressOf(job.fileId)!
    expect(done).toMatchObject({
      kind: 'bank',
      subjectId: 'maths-made-up',
      stage: 'done',
      unlabelled: 0,
      unsplitPages: []
    })
    const qs = papers.pastQuestions(done.pastPaperId!)
    expect(qs).toHaveLength(12)
    expect(qs.filter((q) => q.topic === 'T1')).toHaveLength(6)
    expect(qs.filter((q) => q.topic === 'T2')).toHaveLength(6)
    // Two hint groups: one request with two items, not twelve.
    expect(labelCalls).toHaveLength(1)
    expect(labelCalls[0]).toHaveLength(2)
    expect(papers.getPastPaper(done.pastPaperId!)).toMatchObject({
      kind: 'bank',
      subject: 'Maths made up',
      status: 'done'
    })
  })

  it('unsplit pages are reported', async () => {
    files.set('/made/Maths pack.pdf', pack(20, true))
    const p = pipeline()
    const [job] = await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    // Page 1 contents, page 2 questions 1-2, page 3 the stray page: in a pack it joins question 2.
    expect(p.progressOf(job.fileId)).toMatchObject({ stage: 'done', unsplitPages: [] })
    const q2 = papers.pastQuestions(p.progressOf(job.fileId)!.pastPaperId!)[1]
    expect(q2.pages).toEqual([2, 3])
  })

  it('resumes after restart without duplicates', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    failOnce = true
    const first = pipeline()
    const [job] = await first.add(['/made/Maths pack.pdf'])
    await first.idle()
    const stopped = jobs.get(job.fileId)!
    expect(stopped.stage).toBe('label')
    expect(stopped.error).not.toBeNull()
    const pastPaperId = stopped.pastPaperId!
    expect(papers.pastQuestions(pastPaperId)).toHaveLength(12)

    const second = pipeline()
    second.resume()
    await second.idle()
    expect(jobs.get(job.fileId)).toMatchObject({ stage: 'done', error: null, unlabelled: 0 })
    expect(papers.listPastPapers()).toHaveLength(1)
    const qs = papers.pastQuestions(pastPaperId)
    expect(qs).toHaveLength(12)
    expect(qs.every((q) => q.topic !== '')).toBe(true)
  })

  it('re-split keeps history', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    const p = pipeline()
    const [job] = await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    const pastPaperId = p.progressOf(job.fileId)!.pastPaperId!
    const q3 = papers.pastQuestions(pastPaperId).find((q) => q.sourceKey === 'Q3')!
    papers.markDone(q3.id, 4, '2026-01-02T00:00:00.000Z')
    db.prepare(
      "UPDATE past_questions SET use_count = 2, last_used_at = '2026-01-03' WHERE id = ?"
    ).run(q3.id)

    expect(p.set(job.fileId, { kind: 'paper' }).kindChosen).toBe(true)
    await p.idle()
    const after = papers.pastQuestions(pastPaperId)
    expect(after).toHaveLength(12)
    expect(after.find((q) => q.sourceKey === 'Q3')).toMatchObject({
      id: q3.id,
      doneAt: '2026-01-02T00:00:00.000Z',
      score: 4,
      useCount: 2,
      lastUsedAt: '2026-01-03'
    })
    expect(p.progressOf(job.fileId)).toMatchObject({ kind: 'paper', stage: 'done' })
    expect(papers.getPastPaper(pastPaperId)?.kind).toBe('paper')
  })

  it('large label job waits for approval, and approve finishes it', async () => {
    // One request is needed; a threshold of 0 makes even that wait for him.
    files.set('/made/Maths pack.pdf', pack(12))
    const p = pipeline(0)
    const [job] = await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    expect(p.progressOf(job.fileId)).toMatchObject({
      stage: 'waiting',
      estimate: { requests: 1 }
    })
    expect(labelCalls).toHaveLength(0)
    p.approve(job.fileId)
    await p.idle()
    expect(p.progressOf(job.fileId)).toMatchObject({ stage: 'done', unlabelled: 0 })
    expect(labelCalls).toHaveLength(1)
  })

  it('scheme file pairs and does not become its own job', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    files.set('/made/Maths pack - Markscheme.pdf', scheme(12))
    const p = pipeline()
    await p.add(['/made/Maths pack.pdf', '/made/Maths pack - Markscheme.pdf'])
    await p.idle()
    const all = jobs.list()
    expect(all).toHaveLength(1)
    const schemeId = library.findByPath('/made/Maths pack - Markscheme.pdf')!.id
    expect(all[0]).toMatchObject({ schemeFileId: schemeId, stage: 'done' })
    const qs = papers.pastQuestions(all[0].pastPaperId!)
    expect(qs[0]).toMatchObject({ schemeSource: 'file', schemePages: [1, 1] })
    expect(papers.getPastPaper(all[0].pastPaperId!)?.markschemeFileId).toBe(schemeId)
  })

  it('no subject waits until one is set', async () => {
    files.set('/made/Made-up pack.pdf', pack(12))
    const p = pipeline()
    const [job] = await p.add(['/made/Made-up pack.pdf'])
    await p.idle()
    expect(p.progressOf(job.fileId)).toMatchObject({ stage: 'kind', error: 'no-subject' })
    expect(papers.listPastPapers()).toHaveLength(0)
    p.set(job.fileId, { subjectId: 'other-made-up' })
    await p.idle()
    expect(p.progressOf(job.fileId)).toMatchObject({
      stage: 'done',
      subjectId: 'other-made-up',
      error: null
    })
  })

  it('an old import keeps its details and done marks when the file is added again', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    const fileId = library.upsertFile('', { path: '/made/Maths pack.pdf', size: 1, mtimeMs: 1 })
    const old = papers.addPastPaper({
      fileId,
      subject: 'Maths made up',
      paper: 'Paper 1',
      session: 'May 2019 TZ2'
    })
    const q = {
      pages: [1, 1] as [number, number],
      topic: '',
      commandTerms: [],
      marks: 5,
      text: 'Old made-up text.',
      parts: [],
      schemeSource: null,
      needsCheck: false
    }
    papers.addPastQuestions(old.id, [
      { ...q, number: '2' },
      { ...q, number: '16' }
    ])
    const [two, six] = papers.pastQuestions(old.id)
    papers.markDone(two.id, 3, '2026-01-02')
    papers.markDone(six.id, 4, '2026-01-02')

    const p = pipeline()
    await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    expect(papers.getPastPaper(old.id)).toMatchObject({ paper: 'Paper 1', session: 'May 2019 TZ2' })
    const after = papers.pastQuestions(old.id)
    expect(after.find((x) => x.id === two.id)).toMatchObject({ sourceKey: 'Q2', score: 3 })
    // 16 is not in the file any more, but it was done: it stays.
    expect(after.find((x) => x.id === six.id)).toMatchObject({ score: 4 })
    expect(after).toHaveLength(13)
  })

  it('marking a file as other keeps its row hidden; changing back restores it', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    const p = pipeline()
    const [job] = await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    const id = p.progressOf(job.fileId)!.pastPaperId!
    const [first] = papers.pastQuestions(id)
    papers.markDone(first.id, 5, '2026-01-02')

    p.set(job.fileId, { kind: 'other' })
    await p.idle()
    expect(papers.getPastPaper(id)?.kind).toBe('other')
    expect(papers.listPastPapers()).toHaveLength(0)
    expect(p.progressOf(job.fileId)).toMatchObject({ stage: 'done', pastPaperId: id })

    p.set(job.fileId, { kind: 'bank' })
    await p.idle()
    expect(papers.listPastPapers().map((x) => x.id)).toEqual([id])
    expect(papers.getPastQuestion(first.id)).toMatchObject({ score: 5, topic: 'T1' })
    expect(labelCalls).toHaveLength(1)
  })

  it('a file cut off mid-read is queued for reading again', async () => {
    const fileId = library.upsertFile('', { path: '/made/Maths pack.pdf', size: 1, mtimeMs: 1 })
    jobs.upsert(fileId, { stage: 'read' })
    let read: () => void = () => undefined
    const indexed = new Promise<void>((r) => (read = r))
    const enqueued: number[] = []
    const p = pipeline(undefined, {
      sources: {
        addFileQueued: async () => fileId,
        whenIndexed: () => indexed,
        enqueue: (id) => {
          enqueued.push(id)
          library.addPages(
            id,
            pack(12).map((text, i) => ({ page: i + 1, text }))
          )
          library.setFileIndexed(id, pack(12).length)
          read()
        }
      }
    })
    p.resume()
    await p.idle()
    expect(enqueued).toEqual([fileId])
    expect(jobs.get(fileId)).toMatchObject({ stage: 'done', error: null })
  })

  it('a read that never ends times out with Retry, and the queue moves on', async () => {
    const stuck = library.upsertFile('', { path: '/made/Stuck.pdf', size: 1, mtimeMs: 1 })
    jobs.upsert(stuck, { stage: 'read' })
    const p = pipeline(undefined, {
      readTimeoutMs: 20,
      sources: {
        addFileQueued: async (path) => {
          const id = library.upsertFile('', { path, size: 1, mtimeMs: 1 })
          library.addPages(
            id,
            pack(12).map((text, i) => ({ page: i + 1, text }))
          )
          library.setFileIndexed(id, pack(12).length)
          return id
        },
        whenIndexed: (id) =>
          id === stuck ? new Promise<void>(() => undefined) : Promise.resolve(),
        enqueue: () => undefined
      }
    })
    p.resume()
    const [other] = await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    expect(jobs.get(stuck)).toMatchObject({ stage: 'failed' })
    expect(jobs.get(stuck)!.error).toMatch(/more than 10 minutes/)
    expect(jobs.get(other.fileId)).toMatchObject({ stage: 'done' })
  })

  it('a change made during labelling is not lost', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    let release: () => void = () => undefined
    gate = new Promise<void>((r) => (release = r))
    const p = pipeline()
    const [job] = await p.add(['/made/Maths pack.pdf'])
    while (labelCalls.length === 0) await new Promise((r) => setTimeout(r, 1))
    p.set(job.fileId, { kind: 'paper' })
    gate = null
    release()
    await p.idle()
    const id = p.progressOf(job.fileId)!.pastPaperId!
    expect(p.progressOf(job.fileId)).toMatchObject({ kind: 'paper', stage: 'done', unlabelled: 0 })
    expect(papers.getPastPaper(id)?.kind).toBe('paper')
    expect(labelCalls).toHaveLength(1)
  })

  it('a re-split keeps topics and labels nothing again', async () => {
    files.set('/made/Maths pack.pdf', pack(12))
    const p = pipeline()
    const [job] = await p.add(['/made/Maths pack.pdf'])
    await p.idle()
    p.set(job.fileId, { subjectId: 'maths-made-up' })
    await p.idle()
    const qs = papers.pastQuestions(p.progressOf(job.fileId)!.pastPaperId!)
    expect(qs.every((q) => q.topic !== '')).toBe(true)
    expect(labelCalls).toHaveLength(1)
  })
})
