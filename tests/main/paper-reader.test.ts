import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { PaperReader } from '../../src/main/engine/paper-reader'
import { PaperMarker } from '../../src/main/engine/paper-marker'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { READ_TOOLS } from '../../src/core/engine/tool-schemas'
import type { QuestionPart } from '../../src/core/papers/types'

type Step = (req: TurnRequest) => Promise<{ sessionId: string }>
class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    return this.script.shift()!(req)
  }
}
const part = (label: string, marks: number): QuestionPart => ({
  label,
  prompt: `Part ${label}`,
  marks,
  kind: 'math',
  scheme: [{ code: 'A', marks, text: 'SCHEME-TEXT' }]
})
const image = (): { mediaType: 'image/jpeg'; base64: string } => ({
  mediaType: 'image/jpeg',
  base64: 'AAA'
})

let papers: PapersRepo
let paperId: string
let q1: string
let q2: string

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  papers = new PapersRepo(db)
  const p = papers.createPaper({
    title: 'Made-up mock',
    description: '',
    subject: 'Math AA HL',
    paper: 'Paper 1',
    topics: ['Vectors'],
    minutes: 30,
    calculator: false,
    mix: 'new',
    scope: 'topic',
    model: 'sonnet',
    effort: 'medium'
  })
  paperId = p.id
  q1 = papers.addPaperQuestion(p.id, {
    topic: 'Vectors',
    parts: [part('a', 2), part('b', 3)],
    pastQuestionId: null,
    source: null
  }).id
  q2 = papers.addPaperQuestion(p.id, {
    topic: 'Vectors',
    parts: [part('a', 4)],
    pastQuestionId: null,
    source: null
  }).id
  papers.setPaperStatus(p.id, 'ready')
})

const readQ1: Step = async (req) => {
  expect((await req.onToolCall('reading_done', {})).isError).toBe(true) // nothing read yet
  for (const [label, text, unsure] of [
    ['a', 'x = 7', ['7']],
    ['b', 'y = 2', []]
  ] as const)
    expect(
      (await req.onToolCall('read_answer', { questionId: q1, label, text, unsure: [...unsure] }))
        .isError
    ).toBeFalsy()
  expect((await req.onToolCall('reading_done', {})).isError).toBeFalsy()
  return { sessionId: 'r' }
}

describe('read first, mark second', () => {
  it('stores the scope of a paper', () => {
    expect(papers.getPaper(paperId)!.scope).toBe('topic')
  })

  it('reads photographed questions only, flags unsure bits, and waits for his check', async () => {
    const a = papers.startAttempt(paperId, 'print')
    papers.saveAttempt(a.id, { photos: { [q1]: ['/u/1.jpg'], [q2]: ['/u/2.jpg'] } })
    papers.saveSelfMarks(a.id, { [`${q2}:a`]: 3 })
    papers.addReadingCorrections('Math AA HL', [{ readAs: 'x = 1', corrected: 'x = 7' }])
    const backend = new Fake([readQ1])
    await new PaperReader({ papers, backend, emit: () => undefined, loadImage: image }).read(a.id)
    const req = backend.calls[0]
    expect(req.tools).toEqual(READ_TOOLS)
    expect(req.images).toHaveLength(1) // question 2 is marked by him, so not read
    expect(req.text).toContain('"x = 1" → "x = 7"') // his past correction, as an example
    expect(req.text).not.toContain('SCHEME-TEXT') // nothing is marked while reading
    const got = papers.getAttempt(a.id)!
    expect(got.status).toBe('read')
    expect(got.reading).toEqual([
      { questionId: q1, label: 'a', text: 'x = 7', unsure: ['7'] },
      { questionId: q1, label: 'b', text: 'y = 2', unsure: [] }
    ])
    expect(got.draft).toBeNull()
  })

  it('marks from the checked reading, without the photos, and keeps his own marks', async () => {
    const a = papers.startAttempt(paperId, 'print')
    papers.saveAttempt(a.id, { photos: { [q1]: ['/u/1.jpg'] } })
    papers.saveSelfMarks(a.id, { [`${q2}:a`]: 3 })
    papers.setReading(
      a.id,
      [
        { questionId: q1, label: 'a', text: 'x = 1 (checked)', unsure: [] },
        { questionId: q1, label: 'b', text: '', unsure: [] }
      ],
      'submitted'
    )
    const backend = new Fake([
      async (req) => {
        expect(req.images).toHaveLength(0)
        expect(req.text).toContain('x = 1 (checked)')
        expect(req.text).not.toContain(`id ${q2}`) // he marked question 2 himself
        await req.onToolCall('award', {
          questionId: q1,
          label: 'a',
          awarded: 2,
          codes: ['A2'],
          comment: 'ok'
        })
        await req.onToolCall('award', {
          questionId: q1,
          label: 'b',
          awarded: 0,
          codes: [],
          comment: 'blank',
          pattern: 'sign'
        })
        expect((await req.onToolCall('marking_done', { summary: 's' })).isError).toBeFalsy()
        return { sessionId: 'm' }
      }
    ])
    await new PaperMarker({ papers, backend, emit: () => undefined, loadImage: image }).mark(a.id)
    const got = papers.getAttempt(a.id)!
    expect(got.status).toBe('draft')
    expect(got.draft?.map((m) => [m.label, m.awarded])).toEqual([
      ['a', 2],
      ['b', 0],
      ['a', 3]
    ])
  })

  it('a printed paper he marked entirely himself needs no AI at all', async () => {
    const a = papers.startAttempt(paperId, 'print')
    papers.saveSelfMarks(a.id, { [`${q1}:a`]: 1, [`${q1}:b`]: 3, [`${q2}:a`]: 4 })
    papers.setAttemptStatus(a.id, 'submitted')
    const backend = new Fake([])
    await new PaperMarker({ papers, backend, emit: () => undefined, loadImage: image }).mark(a.id)
    expect(backend.calls).toHaveLength(0)
    expect(papers.getAttempt(a.id)!.draft?.reduce((n, m) => n + m.awarded, 0)).toBe(8)
  })

  it('on screen, a question is marked as he moves on, and the rest at hand-in', async () => {
    const a = papers.startAttempt(paperId, 'app')
    papers.saveAttempt(a.id, { answers: { [`${q2}:a`]: { latex: '4' } } })
    const award =
      (questionId: string, labels: string[]): Step =>
      async (req) => {
        for (const label of labels)
          await req.onToolCall('award', {
            questionId,
            label,
            awarded: 1,
            codes: ['A1'],
            comment: 'c',
            pattern: 'sign'
          })
        await req.onToolCall('marking_done', { summary: 's' })
        return { sessionId: 'x' }
      }
    const backend = new Fake([award(q2, ['a']), award(q1, ['a', 'b'])])
    const marker = new PaperMarker({ papers, backend, emit: () => undefined, loadImage: image })
    await marker.markQuestion(a.id, q2)
    let got = papers.getAttempt(a.id)!
    expect(got.status).toBe('sitting') // still sitting, nothing confirmed
    expect(got.draft).toHaveLength(1)
    papers.setAttemptStatus(a.id, 'submitted')
    await marker.mark(a.id)
    expect(backend.calls[1].text).not.toContain(`id ${q2}`) // already marked
    got = papers.getAttempt(a.id)!
    expect(got.status).toBe('draft')
    expect(got.draft?.map((m) => m.questionId)).toEqual([q1, q1, q2])
  })
})
