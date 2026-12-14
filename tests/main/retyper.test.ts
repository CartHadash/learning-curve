import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { Retyper } from '../../src/main/pipeline/retyper'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import type { NewPastQuestion } from '../../src/core/papers/types'
import type { LineBox } from '../../src/core/pipeline/retype-check'

class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private replies: string[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    req.onText(this.replies.shift() ?? '')
    return { sessionId: 'x' }
  }
}

const Q1 =
  '1. [Maximum mark: 5]\nA made-up line passes through (2, 3).\n(a) Find its gradient. [2]\n(b) Find where it meets y = 7. [3]'
const Q2 = '2. [Maximum mark: 4]\nSolve 5y = 20. [4]'
const GOOD = JSON.stringify({
  parts: [
    {
      label: 'a',
      prompt: 'A made-up line passes through $(2, 3)$. Find its gradient.',
      marks: 2,
      kind: 'math',
      scheme: []
    },
    { label: 'b', prompt: 'Find where it meets $y = 7$.', marks: 3, kind: 'math', scheme: [] }
  ]
})

const L = (text: string, top: number): LineBox => ({ text, top, bottom: top + 0.02 })
const PAGE: LineBox[] = [
  L('1. [Maximum mark: 5]', 0.1),
  L('A made-up line passes through (2, 3).', 0.14),
  L('2. [Maximum mark: 4]', 0.6),
  L('Solve 5y = 20. [4]', 0.64)
]

let papers: PapersRepo
let ids: number[]
let lineCalls: Array<[string, number]>

const q = (number: string, text: string): NewPastQuestion => ({
  number,
  pages: [1, 1],
  topic: 'T1',
  commandTerms: [],
  marks: number === '1' ? 5 : 4,
  text,
  parts: [],
  schemeSource: null,
  needsCheck: false
})

const make = (backend: ModelBackend): Retyper =>
  new Retyper({
    papers,
    backend,
    filePath: () => '/lib/Made up pack.pdf',
    lines: async (file, page) => {
      lineCalls.push([file, page])
      return PAGE
    }
  })

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  papers = new PapersRepo(db)
  const file = new LibraryRepo(db).upsertFile('/lib', {
    path: '/lib/Made up pack.pdf',
    size: 1,
    mtimeMs: 1
  })
  const p = papers.addPastPaper({
    fileId: file,
    subject: 'Maths',
    paper: 'Pack',
    session: '',
    kind: 'bank'
  })
  papers.addPastQuestions(p.id, [q('1', Q1), q('2', Q2)])
  ids = papers.pastQuestions(p.id).map((x) => x.id)
  lineCalls = []
})

describe('Retyper', () => {
  it('retypes once with a small toolless request and never asks again', async () => {
    const backend = new Fake([GOOD])
    const r = make(backend)
    const [a, b] = await Promise.all([r.ensure(ids[0]), r.ensure(ids[0])])
    expect(a.retype?.map((p) => p.label)).toEqual(['a', 'b'])
    expect(b.retype).toEqual(a.retype)
    await make(backend).ensure(ids[0])
    expect(backend.calls).toHaveLength(1)
    expect(backend.calls[0]).toMatchObject({
      toolless: true,
      model: 'haiku',
      effort: 'low',
      images: []
    })
    expect(backend.calls[0].text).toContain('passes through (2, 3)')
    expect(backend.calls[0].text).not.toContain('Solve 5y') // only this question's text
  })

  it('crops from its first line to the next question', async () => {
    const got = await make(new Fake([GOOD])).ensure(ids[0])
    expect(lineCalls).toEqual([['/lib/Made up pack.pdf', 1]])
    expect(got.crop).toHaveLength(1)
    expect(got.crop![0].top).toBeCloseTo(0.09)
    expect(got.crop![0].bottom).toBeCloseTo(0.595)
    expect(got.hasFigure).toBe(false)
  })

  it('an unreadable reply is stored as no parts, so it is shown as a picture', async () => {
    const backend = new Fake(['Sorry, I cannot do that.'])
    const got = await make(backend).ensure(ids[1])
    expect(got.retype).toEqual([])
    expect(got.crop![0].bottom).toBe(1) // the last question runs to the page end
    await make(backend).ensure(ids[1])
    expect(backend.calls).toHaveLength(1)
  })

  it('a question already read into parts needs no request', async () => {
    const backend = new Fake([])
    const parts = [
      { label: 'a', prompt: 'Solve $5y = 20$.', marks: 4, kind: 'math' as const, scheme: [] }
    ]
    papers.replaceBankQuestions(papers.getPastQuestion(ids[1])!.pastPaperId, [
      q('1', Q1),
      { ...q('2', Q2), parts }
    ])
    const got = await make(backend).ensure(ids[1])
    expect(got.retype).toEqual(parts)
    expect(backend.calls).toHaveLength(0)
  })

  it('a file that is not a PDF has no picture', async () => {
    const r = new Retyper({
      papers,
      backend: new Fake([GOOD]),
      filePath: () => '/lib/notes.txt',
      lines: async () => PAGE
    })
    expect((await r.ensure(ids[0])).crop).toEqual([])
  })
})
