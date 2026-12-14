import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { PaperMarker } from '../../src/main/engine/paper-marker'
import { confirmMarking } from '../../src/main/papers/confirm'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { MARK_TOOLS } from '../../src/core/engine/tool-schemas'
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

let papers: PapersRepo
let attemptId: string
let q1: string
let q2: string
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
    session: 'May 2023'
  })
  papers.addPastQuestions(pp.id, [
    {
      number: '4',
      pages: [1, 1],
      topic: 'Vectors',
      commandTerms: [],
      marks: 6,
      text: 'Q',
      parts: [part('a', 6)],
      schemeSource: 'file',
      needsCheck: false
    }
  ])
  pastId = papers.pastQuestions(pp.id)[0].id
  const p = papers.createPaper({
    title: 'T',
    description: '',
    subject: 'Math AA HL',
    paper: 'Paper 1',
    topics: ['Vectors'],
    minutes: 20,
    calculator: false,
    mix: 'mixed',
    model: 'sonnet',
    effort: 'medium'
  })
  q1 = papers.addPaperQuestion(p.id, {
    topic: 'Vectors',
    parts: [part('a', 2), part('b', 4)],
    pastQuestionId: null,
    source: null
  }).id
  q2 = papers.addPaperQuestion(p.id, {
    topic: 'Vectors',
    parts: [part('a', 6)],
    pastQuestionId: pastId,
    source: 'May 2023 Paper 1, question 4'
  }).id
  papers.setPaperStatus(p.id, 'ready')
  const a = papers.startAttempt(p.id, 'app')
  papers.saveAttempt(a.id, {
    answers: { [`${q1}:a`]: { latex: '(2,-1,3)' }, [`${q1}:b`]: { latex: '2' } },
    photos: { [q2]: ['/u/q2.jpg'] },
    secondsUsed: 900
  })
  papers.setAttemptStatus(a.id, 'submitted')
  attemptId = a.id
})

const markAll: Step = async (req) => {
  for (const [questionId, label, awarded] of [
    [q1, 'a', 2],
    [q1, 'b', 1],
    [q2, 'a', 5]
  ] as const)
    expect(
      (
        await req.onToolCall('award', {
          questionId,
          label,
          awarded,
          codes: ['M1'],
          comment: 'ok',
          lost: awarded < 4 ? 'Lost the sign' : undefined,
          topicId: 'g_vec',
          pattern: label === 'a' && awarded === 2 ? undefined : 'sign'
        })
      ).isError
    ).toBeFalsy()
  expect((await req.onToolCall('marking_done', { summary: 'Solid.' })).isError).toBeFalsy()
  return { sessionId: 'x' }
}

describe('PaperMarker', () => {
  it('marks against the scheme with his answers and photos, saving a draft only', async () => {
    const backend = new Fake([markAll])
    await new PaperMarker({
      papers,
      backend,
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'AAA' }),
      systemPrompt: 'MARK'
    }).mark(attemptId)
    expect(backend.calls[0].job.kind).toBe('paper-mark') // every Claude run names its job
    const req = backend.calls[0]
    expect(req).toMatchObject({ systemPrompt: 'MARK', tools: MARK_TOOLS })
    expect(req.text).toContain('SCHEME-TEXT')
    expect(req.text).toContain('(2,-1,3)')
    expect(req.images).toHaveLength(1)
    const a = papers.getAttempt(attemptId)!
    expect(a.status).toBe('draft')
    expect(a.draft).toHaveLength(3)
    expect(a.confirmed).toBeNull()
  })

  it("records each part's topic and pattern, and lists the subject's topics", async () => {
    const backend = new Fake([markAll])
    await new PaperMarker({
      papers,
      backend,
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'AAA' }),
      topicsFor: (subject) =>
        subject === 'Math AA HL'
          ? [
              { id: 'g_vec', name: 'Vectors basics' },
              { id: 'g_plane', name: 'Planes' }
            ]
          : []
    }).mark(attemptId)
    expect(backend.calls[0].text).toContain('g_plane: Planes')
    const draft = papers.getAttempt(attemptId)!.draft!
    expect(draft.map((m) => [m.awarded, m.topicId, m.pattern])).toEqual([
      [2, 'g_vec', null],
      [1, 'g_vec', 'sign'],
      [5, 'g_vec', 'sign']
    ])
  })

  it('refuses to finish while parts are unmarked', async () => {
    let reply = ''
    const backend = new Fake([
      async (req) => {
        await req.onToolCall('award', {
          questionId: q1,
          label: 'a',
          awarded: 2,
          codes: [],
          comment: ''
        })
        reply = (await req.onToolCall('marking_done', { summary: '' })).text
        return { sessionId: 'x' }
      }
    ])
    await new PaperMarker({
      papers,
      backend,
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'A' })
    }).mark(attemptId)
    expect(reply).toMatch(/1\(b\)/)
    expect(papers.getAttempt(attemptId)!.status).toBe('failed')
  })

  it('confirming saves the marks, marks reused past questions done and refreshes the tracker', async () => {
    await new PaperMarker({
      papers,
      backend: new Fake([markAll]),
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'A' })
    }).mark(attemptId)
    let refreshed = 0
    const r = confirmMarking(
      papers,
      {
        refresh: () => {
          refreshed++
          return { ok: true, path: '/x' }
        }
      },
      attemptId
    )
    expect(papers.getAttempt(attemptId)!.status).toBe('confirmed')
    expect(papers.getPastQuestion(pastId)).toMatchObject({ score: 5 })
    expect(papers.getPastQuestion(pastId)!.doneAt).toBeTruthy()
    expect(refreshed).toBe(1)
    expect(r.lostTopics).toEqual(['Vectors'])
  })

  it('confirming records the attempt for his marks', async () => {
    await new PaperMarker({
      papers,
      backend: new Fake([markAll]),
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'A' })
    }).mark(attemptId)
    const recorded: unknown[] = []
    confirmMarking(papers, { refresh: () => ({ ok: true, path: '/x' }) }, attemptId, (r) =>
      recorded.push(r)
    )
    expect(recorded).toEqual([
      expect.objectContaining({
        attemptId,
        subject: 'Math AA HL',
        name: 'T',
        got: 8,
        max: 12,
        tAllowed: 20,
        tUsed: 15,
        calc: 'none',
        timed: true,
        parts: [
          { topicId: 'g_vec', awarded: 2, marks: 2, pattern: null },
          { topicId: 'g_vec', awarded: 1, marks: 4, pattern: 'sign' },
          { topicId: 'g_vec', awarded: 5, marks: 6, pattern: 'sign' }
        ]
      })
    ])
  })
})

describe('editing a draft', () => {
  it("editDraftMark changes a part's topic and pattern", async () => {
    await new PaperMarker({
      papers,
      backend: new Fake([markAll]),
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'A' })
    }).mark(attemptId)
    papers.editDraftMark(attemptId, q1, 'b', 1, { topicId: 'g_plane', pattern: 'rounding' })
    const m = papers
      .getAttempt(attemptId)!
      .draft!.find((x) => x.questionId === q1 && x.label === 'b')!
    expect([m.topicId, m.pattern]).toEqual(['g_plane', 'rounding'])
    expect(() =>
      papers.editDraftMark(attemptId, q1, 'b', 1, { pattern: 'nonsense' as never })
    ).toThrow(/pattern/)
  })

  it('a confirmed marking is saved all at once or not at all', async () => {
    await new PaperMarker({
      papers,
      backend: new Fake([markAll]),
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'A' })
    }).mark(attemptId)
    expect(() =>
      confirmMarking(papers, { refresh: () => ({ ok: true, path: '/x' }) }, attemptId, () => {
        throw new Error('disk full')
      })
    ).toThrow('disk full')
    // Nothing half-done: still a draft he can confirm again, and the past question not done.
    expect(papers.getAttempt(attemptId)!.status).toBe('draft')
    expect(papers.getPastQuestion(pastId)!.doneAt).toBeFalsy()
  })

  it('a lost mark Claude twice leaves without a pattern is kept, for him to name in review', async () => {
    const award = (pattern?: string): Record<string, unknown> => ({
      questionId: q1,
      label: 'b',
      awarded: 1,
      codes: ['M1'],
      comment: 'ok',
      lost: 'Lost the sign',
      topicId: 'g_vec',
      pattern
    })
    const step: Step = async (req) => {
      expect((await req.onToolCall('award', award())).isError).toBe(true) // asked once
      expect((await req.onToolCall('award', award())).isError).toBeFalsy() // then kept
      for (const [questionId, label, awarded] of [
        [q1, 'a', 2],
        [q2, 'a', 5]
      ] as const)
        await req.onToolCall('award', { ...award('sign'), questionId, label, awarded })
      expect((await req.onToolCall('marking_done', { summary: 'ok' })).isError).toBeFalsy()
      return { sessionId: 'x' }
    }
    await new PaperMarker({
      papers,
      backend: new Fake([step]),
      emit: () => undefined,
      loadImage: () => ({ mediaType: 'image/jpeg', base64: 'A' })
    }).mark(attemptId)
    const a = papers.getAttempt(attemptId)!
    expect(a.status).toBe('draft')
    expect(a.draft!.find((m) => m.questionId === q1 && m.label === 'b')!.pattern).toBeNull()
  })
})

describe('strict IB marking (study tools design §8)', () => {
  it('the marking prompt judges each answer against its command term and explains every lost mark', async () => {
    const { readFileSync } = await import('node:fs')
    const prompt = readFileSync('src/main/engine/prompts/mark-paper.md', 'utf8')
    expect(prompt).toMatch(/command term/i)
    expect(prompt).toMatch(/state_? needs[\s\S]*explain_? needs[\s\S]*show that_? needs/i)
    expect(prompt).toMatch(/every mark he lost/i)
  })
})
