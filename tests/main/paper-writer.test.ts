import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { PaperWriter } from '../../src/main/engine/paper-writer'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest
} from '../../src/main/engine/model-backend'
import { PAPER_TOOLS } from '../../src/core/engine/tool-schemas'
import type { QuestionPart } from '../../src/core/papers/types'

type Step = (req: TurnRequest) => Promise<{ sessionId: string }>
class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const s = this.script.shift()
    if (!s) throw new Error('no step')
    return s(req)
  }
}
const part = (label: string, marks: number): QuestionPart => ({
  label,
  prompt: `Part ${label}`,
  marks,
  kind: 'math' as const,
  scheme: [
    { code: 'M', marks: 1, text: 'method' },
    { code: 'A', marks: marks - 1, text: 'answer' }
  ]
})

let papers: PapersRepo
let paperId: string
let pastId: number

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  papers = new PapersRepo(db)
  const f = new LibraryRepo(db).upsertFile('/lib', { path: '/lib/P.pdf', size: 1, mtimeMs: 1 })
  const pp = papers.addPastPaper({
    fileId: f,
    subject: 'Math AA HL',
    paper: 'Paper 1',
    session: 'May 2023 TZ1'
  })
  papers.addPastQuestions(pp.id, [
    {
      number: '4',
      pages: [3, 3],
      topic: 'Vectors',
      commandTerms: ['Find'],
      marks: 6,
      text: 'Find the angle between…',
      parts: [part('a', 6)],
      schemeSource: 'file',
      needsCheck: false
    }
  ])
  pastId = papers.pastQuestions(pp.id)[0].id
  paperId = papers.createPaper({
    title: 'Vectors paper',
    description: 'Like P1',
    subject: 'Math AA HL',
    paper: 'Paper 1',
    topics: ['Vectors'],
    minutes: 22,
    calculator: false,
    mix: 'mixed',
    model: 'sonnet',
    effort: 'medium'
  }).id
})

const writer = (backend: ModelBackend): PaperWriter =>
  new PaperWriter({ papers, backend, emit: () => undefined, systemPrompt: 'WRITE' })

describe('PaperWriter', () => {
  it('writes a paper from new and reused questions, then marks it ready', async () => {
    const backend = new Fake([
      async (req) => {
        expect(req.text).toContain('Target: about 20 marks')
        expect(req.text).toContain('find_questions')
        expect(req.text).not.toContain('Find the angle') // questions are found, not pasted
        const found = await req.onToolCall('find_questions', { topics: ['Vectors'] })
        expect(found.text).toContain(`${pastId}: Vectors, 6 marks, May 2023 TZ1. Find the angle`)
        for (const r of [
          await req.onToolCall('add_question', {
            topic: 'Vectors',
            parts: [part('a', 4), part('b', 6)]
          }),
          await req.onToolCall('add_question', { reuse: pastId }),
          await req.onToolCall('add_question', { topic: 'Vectors', parts: [part('a', 4)] }),
          await req.onToolCall('paper_done', { note: 'Balanced.' })
        ])
          expect(r.isError).toBeFalsy()
        return { sessionId: 'x' }
      }
    ])
    await writer(backend).write(paperId)
    expect(backend.calls[0].job.kind).toBe('paper-write') // every Claude run names its job
    expect(backend.calls[0]).toMatchObject({
      systemPrompt: 'WRITE',
      tools: PAPER_TOOLS,
      model: 'sonnet',
      effort: 'medium'
    })
    expect(papers.getPaper(paperId)!.status).toBe('ready')
    const qs = papers.paperQuestions(paperId)
    expect(qs).toHaveLength(3)
    expect(qs[1]).toMatchObject({
      pastQuestionId: pastId,
      source: 'May 2023 TZ1 Paper 1, question 4'
    })
    expect(papers.paperMarks(paperId)).toBe(20)
    // The finished paper counts one use of the real question it took.
    expect(papers.getPastQuestion(pastId)).toMatchObject({ useCount: 1 })
    expect(papers.getPastQuestion(pastId)!.lastUsedAt).not.toBeNull()
  })

  it('a failed turn leaves the questions already accepted and offers Retry', async () => {
    const backend = new Fake([
      async (req) => {
        await req.onToolCall('add_question', { topic: 'Vectors', parts: [part('a', 5)] })
        throw new Error('network down')
      },
      async (req) => {
        expect(req.text).toContain('Already on the paper: 1 question, 5 marks')
        await req.onToolCall('add_question', {
          topic: 'Vectors',
          parts: [part('a', 6), part('b', 9)]
        })
        await req.onToolCall('paper_done', { note: '' })
        return { sessionId: 'x' }
      }
    ])
    const w = writer(backend)
    await w.write(paperId)
    expect(papers.getPaper(paperId)).toMatchObject({ status: 'failed' })
    expect(papers.paperQuestions(paperId)).toHaveLength(1)
    await w.write(paperId)
    expect(papers.getPaper(paperId)!.status).toBe('ready')
  })

  it('a turn that stops before paper_done fails with a plain message', async () => {
    const backend = new Fake([async () => ({ sessionId: 'x' })])
    await writer(backend).write(paperId)
    expect(papers.getPaper(paperId)!.error).toMatch(/not finished/i)
  })

  it('a paper whose Claude was stopped (Stop, or quitting) shows failed with Retry', async () => {
    const backend = new Fake([
      async () => {
        throw new BackendError('stopped', 'Stopped.')
      }
    ])
    await writer(backend).write(paperId)
    expect(papers.getPaper(paperId)).toMatchObject({ status: 'failed', error: 'Stopped.' })
  })

  it('a reused question whose markscheme Claude wrote says so', async () => {
    const backend = new Fake([
      async (req) => {
        await req.onToolCall('add_question', {
          reuse: pastId,
          parts: [part('a', 2), part('b', 4)]
        })
        await req.onToolCall('add_question', { topic: 'Vectors', parts: [part('a', 4)] })
        await req.onToolCall('add_question', { topic: 'Vectors', parts: [part('a', 10)] })
        await req.onToolCall('paper_done', { note: '' })
        return { sessionId: 'x' }
      }
    ])
    await writer(backend).write(paperId)
    const reused = papers.paperQuestions(paperId).find((q) => q.pastQuestionId === pastId)!
    expect(reused.source).toMatch(/question 4 \(markscheme written by Claude\)$/)
  })

  it('Retry is refused on a finished paper', async () => {
    const backend = new Fake([
      async (req) => {
        await req.onToolCall('add_question', {
          topic: 'Vectors',
          parts: [part('a', 4), part('b', 6)]
        })
        await req.onToolCall('add_question', { topic: 'Vectors', parts: [part('a', 4)] })
        await req.onToolCall('add_question', { topic: 'Vectors', parts: [part('a', 6)] })
        await req.onToolCall('paper_done', { note: '' })
        return { sessionId: 'x' }
      }
    ])
    const w = writer(backend)
    await w.write(paperId)
    expect(papers.getPaper(paperId)!.status).toBe('ready')
    await w.write(paperId) // a stray Retry
    expect(backend.calls).toHaveLength(1)
    expect(papers.paperQuestions(paperId)).toHaveLength(3)
  })

  it('a new-questions paper is refused find_questions and reuse', async () => {
    const id = papers.createPaper({
      ...papers.getPaper(paperId)!,
      mix: 'new'
    }).id
    const backend = new Fake([
      async (req) => {
        expect(req.text).toContain('Write new questions only.')
        expect((await req.onToolCall('find_questions', {})).isError).toBe(true)
        expect((await req.onToolCall('add_question', { reuse: pastId })).isError).toBe(true)
        return { sessionId: 'x' }
      }
    ])
    await writer(backend).write(id)
  })
})

describe('PaperWriter with bank questions', () => {
  const BANK_TEXT =
    '7. [Maximum mark: 6]\nA made-up particle moves with velocity v = 3t.\n(a) Find v when t = 2. [2]\n(b) Find the distance in the first 4 seconds. [4]'
  const retyped: QuestionPart[] = [
    {
      label: 'a',
      prompt: 'A made-up particle moves with velocity $v = 3t$. Find $v$ when $t = 2$.',
      marks: 2,
      kind: 'math',
      scheme: []
    },
    {
      label: 'b',
      prompt: 'Find the distance in the first $4$ seconds.',
      marks: 4,
      kind: 'math',
      scheme: []
    }
  ]
  let bankId: number
  let ensured: number[]

  beforeEach(() => {
    const db = openDatabase(':memory:')
    migrate(db)
    papers = new PapersRepo(db)
    const f = new LibraryRepo(db).upsertFile('/lib', {
      path: '/lib/Made up pack.pdf',
      size: 1,
      mtimeMs: 1
    })
    const pp = papers.addPastPaper({
      fileId: f,
      subject: 'Made-up Maths',
      subjectId: 'maths',
      paper: 'Pack',
      session: '',
      kind: 'bank'
    })
    papers.addPastQuestions(pp.id, [
      {
        number: '7',
        pages: [2, 2],
        topic: 'K1.2',
        commandTerms: [],
        marks: 6,
        text: BANK_TEXT,
        parts: [],
        schemeSource: null,
        needsCheck: false,
        session: 'Nov 2019',
        level: 'SL'
      }
    ])
    bankId = papers.pastQuestions(pp.id)[0].id
    paperId = papers.createPaper({
      title: 'Kinematics',
      description: '',
      subject: 'Made-up Maths',
      paper: 'Paper 1',
      topics: ['Kinematics'],
      minutes: 7,
      calculator: true,
      mix: 'past',
      model: 'sonnet',
      effort: 'medium'
    }).id
    ensured = []
  })

  const bankWriter = (backend: ModelBackend): PaperWriter =>
    new PaperWriter({
      papers,
      backend,
      emit: () => undefined,
      systemPrompt: 'WRITE',
      subjects: {
        idOf: (name) => (name === 'Made-up Maths' ? 'maths' : null),
        topics: () => [{ code: 'K1.2', name: 'Made-up kinematics' }]
      },
      retyper: {
        ensure: async (id) => {
          ensured.push(id)
          papers.saveRetype(id, { retype: retyped, hasFigure: false, crop: [] })
          return papers.getPastQuestion(id)!
        }
      }
    })

  it('finds, retypes once, asks for a scheme with the printed parts, and keeps their wording', async () => {
    const withScheme = (p: QuestionPart): QuestionPart => ({
      ...p,
      prompt: 'Reworded by the model',
      scheme: [{ code: 'A', marks: p.marks, text: 'answer' }]
    })
    const backend = new Fake([
      async (req) => {
        expect(req.text).toContain('K1.2: Made-up kinematics')
        const found = await req.onToolCall('find_questions', {
          topics: ['K1.2'],
          marks: [4, 8],
          level: 'SL'
        })
        expect(found.text).toContain(`${bankId}: K1.2, 6 marks, Nov 2019. A made-up particle`)
        const first = await req.onToolCall('add_question', { reuse: bankId })
        expect(first.isError).toBe(true)
        expect(first.text).toContain('(b) [4] Find the distance in the first $4$ seconds.')
        const second = await req.onToolCall('add_question', {
          reuse: bankId,
          parts: retyped.map(withScheme)
        })
        expect(second.isError).toBeFalsy()
        expect((await req.onToolCall('paper_done', { note: '' })).isError).toBeFalsy()
        return { sessionId: 'x' }
      }
    ])
    await bankWriter(backend).write(paperId)
    expect(papers.getPaper(paperId)!.status).toBe('ready')
    const [q] = papers.paperQuestions(paperId)
    expect(q.pastQuestionId).toBe(bankId)
    expect(q.parts.map((p) => p.prompt)).toEqual(retyped.map((p) => p.prompt))
    expect(q.parts[1].scheme).toEqual([{ code: 'A', marks: 4, text: 'answer' }])
    expect(papers.getPastQuestion(bankId)!.useCount).toBe(1)
  })

  it('a question from another subject is refused', async () => {
    const id = papers.createPaper({ ...papers.getPaper(paperId)!, subject: 'Made-up History' }).id
    const backend = new Fake([
      async (req) => {
        const r = await req.onToolCall('add_question', { reuse: bankId })
        expect(r.isError).toBe(true)
        expect(r.text).toMatch(/not a question from his files/)
        return { sessionId: 'x' }
      }
    ])
    await bankWriter(backend).write(id)
    expect(ensured).toEqual([])
  })
})
