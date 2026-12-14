import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { PaperImporter } from '../../src/main/engine/paper-importer'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest
} from '../../src/main/engine/model-backend'

class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private replies: string[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    req.onText(this.replies.shift() ?? '')
    return { sessionId: 'x' }
  }
}
const reply = (o: unknown): string => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``
const twoQuestions = reply({
  questions: [
    {
      number: '1',
      pages: [1, 1],
      topic: 'Vectors',
      commandTerms: ['Find'],
      marks: 5,
      text: 'Find n.',
      parts: [
        {
          label: 'a',
          prompt: 'Find n.',
          marks: 5,
          kind: 'math',
          scheme: [{ code: 'A', marks: 5, text: '(2,-1,3)' }]
        }
      ]
    },
    {
      number: '2',
      pages: [2, 2],
      topic: 'Calculus',
      commandTerms: ['Show that'],
      marks: 4,
      text: 'Show that…'
    }
  ]
})

let papers: PapersRepo
let library: LibraryRepo
let paperFile: number
let schemeFile: number

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  papers = new PapersRepo(db)
  library = new LibraryRepo(db)
  paperFile = library.upsertFile('/lib', { path: '/lib/May23 P1.pdf', size: 1, mtimeMs: 1 })
  library.addPages(paperFile, [
    { page: 1, text: '1. Find a vector normal to 2x - y + 3z = 5. [5]' },
    { page: 2, text: '2. Show that the derivative of x^2 is 2x. [4]' }
  ])
  library.setFileIndexed(paperFile, 2)
  schemeFile = library.upsertFile('/lib', { path: '/lib/May23 P1 MS.pdf', size: 1, mtimeMs: 1 })
  library.addPages(schemeFile, [{ page: 1, text: '1. A5 (2,-1,3)' }])
  library.setFileIndexed(schemeFile, 1)
})

const meta = { subject: 'Math AA HL', paper: 'Paper 1', session: 'May 2023 TZ1' }

describe('PaperImporter', () => {
  it('splits a paper into the bank on haiku, toolless, with its markscheme', async () => {
    const backend = new Fake([twoQuestions])
    const x = new PaperImporter({
      papers,
      library,
      backend,
      emit: () => undefined,
      systemPrompt: 'SPLIT'
    })
    const p = await x.importPaper(paperFile, meta, schemeFile)
    expect(backend.calls[0].job.kind).toBe('paper-import') // every Claude run names its job
    expect(backend.calls[0]).toMatchObject({
      model: 'haiku',
      effort: 'low',
      toolless: true,
      systemPrompt: 'SPLIT'
    })
    expect(backend.calls[0].text).toContain('Find a vector normal')
    expect(backend.calls[0].text).toContain('Markscheme')
    expect(p.status).toBe('done')
    const qs = papers.pastQuestions(p.id)
    expect(qs).toHaveLength(2)
    expect(qs[0].schemeSource).toBe('file')
    expect(qs[1].schemeSource).toBeNull()
  })

  it('a file not indexed yet says so', async () => {
    const f = library.upsertFile('/lib', { path: '/lib/New.pdf', size: 1, mtimeMs: 1 })
    const x = new PaperImporter({ papers, library, backend: new Fake([]), emit: () => undefined })
    await expect(x.importPaper(f, meta)).rejects.toThrow(/not read yet/i)
  })

  it('a bad reply fails the import with a plain message and keeps old questions', async () => {
    const x = new PaperImporter({
      papers,
      library,
      backend: new Fake([twoQuestions, 'nothing']),
      emit: () => undefined
    })
    const first = await x.importPaper(paperFile, meta)
    const again = await x.importPaper(paperFile, meta)
    expect(again.status).toBe('failed')
    expect(again.error).toBeTruthy()
    expect(papers.pastQuestions(first.id)).toHaveLength(2)
  })

  it('each part of a long paper gets the matching part of a long markscheme', async () => {
    const big = library.upsertFile('/lib', { path: '/lib/Nov23 P1.pdf', size: 1, mtimeMs: 1 })
    library.addPages(
      big,
      [1, 2, 3, 4].map((n) => ({ page: n, text: `${n}. Question ${n}. ${'x'.repeat(10_000)}` }))
    )
    library.setFileIndexed(big, 4)
    const ms = library.upsertFile('/lib', { path: '/lib/Nov23 P1 MS.pdf', size: 1, mtimeMs: 1 })
    library.addPages(
      ms,
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
        page: n,
        text: `Scheme page ${n}. ${'y'.repeat(5_000)}`
      }))
    )
    library.setFileIndexed(ms, 8)
    const backend = new Fake([twoQuestions, twoQuestions])
    const x = new PaperImporter({ papers, library, backend, emit: () => undefined })
    await x.importPaper(big, meta, ms)
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[0].text).toContain('Scheme page 1.')
    expect(backend.calls[1].text).toContain('Scheme page 8.')
  })

  it('a question cut across two parts keeps its fuller reading, both pages, and a check flag', async () => {
    const big = library.upsertFile('/lib', { path: '/lib/Nov23 P2.pdf', size: 1, mtimeMs: 1 })
    library.addPages(
      big,
      [1, 2, 3, 4].map((n) => ({ page: n, text: `${n}. ${'x'.repeat(10_000)}` }))
    )
    library.setFileIndexed(big, 4)
    const q = (text: string, pages: [number, number]): unknown => ({
      number: '2',
      pages,
      topic: 'Vectors',
      commandTerms: [],
      marks: 6,
      text
    })
    const backend = new Fake([
      reply({ questions: [q('Find the plane…', [2, 2])] }),
      reply({ questions: [q('Find the plane through A and B, then its distance from O.', [3, 3])] })
    ])
    const x = new PaperImporter({ papers, library, backend, emit: () => undefined })
    const p = await x.importPaper(big, meta)
    const [only] = papers.pastQuestions(p.id)
    expect(only.text).toBe('Find the plane through A and B, then its distance from O.')
    expect(only.pages).toEqual([2, 3])
    expect(only.needsCheck).toBe(true)
  })

  it('a stopped read says so plainly, shows its parts, and Retry reads the same file again', async () => {
    let stop = true
    const backend: ModelBackend = {
      runTurn: async (req) => {
        if (stop) throw new BackendError('stopped', 'aborted')
        req.onText(twoQuestions)
        return { sessionId: 'x' }
      }
    }
    const progress: Array<{ part: number; of: number } | null> = []
    const x: PaperImporter = new PaperImporter({
      papers,
      library,
      backend,
      emit: (p) => progress.push(x.progressOf(p.id))
    })
    const first = await x.importPaper(paperFile, meta)
    expect(first.status).toBe('failed')
    expect(first.error).toBe('Reading was stopped.')
    expect(progress).toContainEqual({ part: 1, of: 1 })
    stop = false
    const again = await x.read(first.id)
    expect(again?.status).toBe('done')
    expect(papers.pastQuestions(first.id)).toHaveLength(2)
    papers.removePastPaper(first.id)
    expect(papers.getPastPaper(first.id)).toBeNull()
    expect(papers.pastQuestions(first.id)).toHaveLength(0)
  })
})
