import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { PracticeRepo } from '../../src/main/db/practice-repo'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { PracticeTools } from '../../src/main/engine/practice-tools'
import { TurnRunner, type TurnRunnerDeps } from '../../src/main/engine/turn-runner'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { PRACTICE_TOOLS } from '../../src/core/engine/tool-schemas'
import type { TurnUpdate } from '../../src/shared/ipc'
import { withPersona } from '../../src/core/personas/persona'
import { builtInPersona } from '../../src/main/engine/personas'
import { personaLibrary } from '../fixtures/persona-library'

type Step = (req: TurnRequest) => Promise<{ sessionId: string }>
class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

const SOLUTION = 'Read the coefficients of x, y and z: the normal is (2, -1, 3).'
const posed = {
  mode: 'recall',
  kind: 'choice',
  prompt: 'Which vector is normal to $2x-y+3z=5$?',
  options: ['$(2,-1,3)$', '$(5,0,0)$'],
  correctIndex: 0,
  modelSolution: SOLUTION,
  targetIds: [1]
}
const poseStep =
  (o: Record<string, unknown> = {}): Step =>
  async (req) => {
    req.onText('A warm-up.')
    const r = await req.onToolCall('pose_problem', { ...posed, ...o })
    expect(r.isError).toBeFalsy()
    // The turn ends the usual way after a problem (token fix 2026-12-15, turn-end.ts).
    expect(r.endTurn).toBeFalsy()
    return { sessionId: 'sdk' }
  }
const verdictStep =
  (args: Record<string, unknown>): Step =>
  async (req) => {
    const r = await req.onToolCall('problem_verdict', args)
    expect(r.isError).toBeFalsy()
    expect(r.endTurn).toBeFalsy()
    req.onText('Next one coming.')
    return { sessionId: 'sdk' }
  }
const say =
  (text: string): Step =>
  async (req) => {
    req.onText(text)
    return { sessionId: 'sdk' }
  }

let sessions: SessionsRepo
let practice: PracticeRepo
let reviews: ReviewsRepo
let db: ReturnType<typeof openDatabase>
let updates: TurnUpdate[]
let sid: string

const runner = (backend: ModelBackend, personas?: TurnRunnerDeps['personas']): TurnRunner =>
  new TurnRunner({
    repo: sessions,
    backend,
    emit: (u) => updates.push(u),
    systemPrompt: 'LESSON',
    personas,
    practice: new PracticeTools({
      practice,
      sessions,
      emit: (u) => updates.push(u),
      // Like the graph: only ideas that still exist.
      ideas: (ids) =>
        ids
          .filter((id) => db.prepare('SELECT 1 FROM propositions WHERE id = ?').get(id))
          .map((id) => ({ id, text: `Idea ${id}` })),
      systemPrompt: 'PRACTICE',
      reviews,
      today: () => '2026-12-10'
    })
  })

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  practice = new PracticeRepo(db)
  reviews = new ReviewsRepo(db)
  // Made-up ideas 1–3, learned long ago.
  for (const id of [1, 2, 3])
    db.prepare(
      'INSERT INTO propositions (id, text, norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, `Idea ${id}`, `idea ${id}`, '2026-11-01T12:00:00Z', '2026-11-01T12:00:00Z')
  updates = []
  sid = sessions.createSession('Planes and normals', 'sonnet', 'medium', 'practice', [1]).id
})

describe('practice sessions', () => {
  it('the first practice turn poses a recall problem and the solution stays hidden', async () => {
    const backend = new FakeBackend([poseStep()])
    await runner(backend).start(sid)
    expect(backend.calls[0]).toMatchObject({ systemPrompt: 'PRACTICE', tools: PRACTICE_TOOLS })
    expect(backend.calls[0].text).toContain('[Practice]')
    expect(backend.calls[0].text).toContain('1: Idea 1')
    expect(practice.openProblem(sid)?.modelSolution).toBe(SOLUTION)
    expect(JSON.stringify(updates)).not.toContain(SOLUTION)
    expect(sessions.getTurnState(sid).status).toBe('idle')
  })

  it('an answer is graded locally and the verdict is recorded with where it broke', async () => {
    const backend = new FakeBackend([
      poseStep(),
      verdictStep({ verdict: 'wrong', firstBreak: 'Took the constant 5 as part of the normal.' })
    ])
    const r = runner(backend)
    await r.start(sid)
    const p = practice.openProblem(sid)!
    await r.answerProblem(sid, p.id, { choiceIndex: 1, confidence: 60 })
    expect(backend.calls[1].text).toContain('Graded: incorrect')
    const done = practice.listProblems(sid)[0]
    expect(done).toMatchObject({
      verdict: 'wrong',
      firstBreak: 'Took the constant 5 as part of the normal.'
    })
    expect(done.endedAt).toBeTruthy()
  })

  it('a hint is stored with its level, and the solution is shown once the problem ends', async () => {
    const backend = new FakeBackend([
      poseStep(),
      async (req) => {
        expect(req.text).toMatch(/asks for a hint/i)
        const r = await req.onToolCall('give_hint', { level: 2, text: 'Look at the coefficients.' })
        expect(r.isError).toBeFalsy()
        return { sessionId: 'sdk' }
      },
      verdictStep({ verdict: 'right', whatWorked: 'Read n straight off.' })
    ])
    const r = runner(backend)
    await r.start(sid)
    await r.askHint(sid)
    const p = practice.openProblem(sid)!
    expect(p.hints).toEqual([{ level: 2, text: 'Look at the coefficients.' }])
    const before = updates.filter((u) => u.kind === 'problem').at(-1)!.data as {
      modelSolution?: string
    }
    expect(before.modelSolution).toBeUndefined()
    await r.answerProblem(sid, p.id, { choiceIndex: 0 })
    const after = updates.filter((u) => u.kind === 'problem').at(-1)!.data as {
      modelSolution?: string
    }
    expect(after.modelSolution).toBe(SOLUTION)
  })

  it('a free message keeps the problem open and counts no hint', async () => {
    const backend = new FakeBackend([poseStep(), say('It means perpendicular to the plane.')])
    const r = runner(backend)
    await r.start(sid)
    await r.message(sid, 'What does normal mean here?')
    const p = practice.openProblem(sid)!
    expect(p.hints).toEqual([])
    expect(p.endedAt).toBeUndefined()
    expect(backend.calls[1].text).toContain('What does normal mean here?')
  })

  it('the model cannot finish while a miss is owed, but he can', async () => {
    const results: string[] = []
    const tryDone: Step = async (req) => {
      results.push((await req.onToolCall('practice_done', { summary: 'All good.' })).text)
      return { sessionId: 'sdk' }
    }
    const backend = new FakeBackend([
      poseStep(),
      verdictStep({ verdict: 'wrong', firstBreak: 'Sign slip.' }),
      tryDone,
      tryDone
    ])
    const r = runner(backend)
    await r.start(sid)
    await r.answerProblem(sid, practice.openProblem(sid)!.id, { choiceIndex: 1 })
    await r.nextProblem(sid)
    expect(results[0]).toMatch(/retest/i)
    expect(sessions.getSession(sid)!.phase).not.toBe('done')
    await r.endPractice(sid)
    expect(results[1]).toBe('Practice finished.')
    expect(sessions.getSession(sid)!.phase).toBe('done')
  })

  it('a turn that ends with an answered problem and no verdict is nudged once, then fails with Retry', async () => {
    const backend = new FakeBackend([poseStep(), say('Hmm.'), say('Still thinking.')])
    const r = runner(backend)
    await r.start(sid)
    await r.answerProblem(sid, practice.openProblem(sid)!.id, { choiceIndex: 0 })
    expect(backend.calls).toHaveLength(3)
    expect(backend.calls[2].text).toMatch(/problem_verdict/)
    expect(sessions.getTurnState(sid)).toMatchObject({ status: 'error' })
  })

  it('a failed turn puts the open problem back as it was', async () => {
    const backend = new FakeBackend([
      poseStep(),
      async (req) => {
        await req.onToolCall('give_hint', { level: 4, text: 'The whole answer.' })
        throw new Error('network down')
      }
    ])
    const r = runner(backend)
    await r.start(sid)
    await r.askHint(sid)
    expect(practice.openProblem(sid)!.hints).toEqual([])
    expect(sessions.getTurnState(sid).status).toBe('error')
  })

  it('a reset replay leaves out hidden solutions', async () => {
    const backend = new FakeBackend([poseStep(), say('Take your time.')])
    const r = runner(backend)
    await r.start(sid)
    sessions.updateSession(sid, { sdkSessionId: null })
    await r.message(sid, 'Can you repeat the question?')
    expect(backend.calls[1].text).not.toContain(SOLUTION)
  })

  it('a retest names the problem by its number and clears what is owed', async () => {
    const results: string[] = []
    const backend = new FakeBackend([
      poseStep(),
      verdictStep({ verdict: 'wrong', firstBreak: 'Sign slip.' }),
      async (req) => {
        expect(req.text).toContain('problem 1 (missed)')
        const r = await req.onToolCall('pose_problem', { ...posed, retestOf: 1 })
        results.push(r.text)
        expect(r.isError).toBeFalsy()
        return { sessionId: 'sdk' }
      }
    ])
    const r = runner(backend)
    await r.start(sid)
    await r.answerProblem(sid, practice.openProblem(sid)!.id, { choiceIndex: 1 })
    await r.nextProblem(sid)
    const [first, retest] = practice.listProblems(sid)
    expect(retest.retestOf).toBe(first.id)
  })

  it('a reset replay includes the problems so far, without open solutions', async () => {
    const backend = new FakeBackend([poseStep(), say('Take your time.')])
    const r = runner(backend)
    await r.start(sid)
    sessions.updateSession(sid, { sdkSessionId: null })
    await r.message(sid, 'Can you repeat the question?')
    expect(backend.calls[1].text).toContain('Which vector is normal to')
    expect(backend.calls[1].text).not.toContain(SOLUTION)
  })

  it('a free message cannot be answered with a hint', async () => {
    let reply = ''
    const backend = new FakeBackend([
      poseStep(),
      async (req) => {
        reply = (await req.onToolCall('give_hint', { level: 3, text: 'n is (a,b,c).' })).text
        return { sessionId: 'sdk' }
      }
    ])
    const r = runner(backend)
    await r.start(sid)
    await r.message(sid, 'What does normal mean?')
    expect(reply).toMatch(/only when he has asked/i)
    expect(practice.openProblem(sid)!.hints).toEqual([])
  })

  it('quitting mid-turn puts the open problem back on the next launch', async () => {
    const backend = new FakeBackend([
      poseStep(),
      async (req) => {
        await req.onToolCall('give_hint', { level: 2, text: 'Look at the coefficients.' })
        return new Promise(() => undefined) // the app quits while this turn runs
      }
    ])
    const r = runner(backend)
    await r.start(sid)
    void r.askHint(sid)
    await new Promise((ok) => setTimeout(ok, 20))
    expect(practice.openProblem(sid)!.hints).toHaveLength(1)
    runner(new FakeBackend([])).recoverInterrupted()
    expect(practice.openProblem(sid)!.hints).toEqual([])
    expect(sessions.getTurnState(sid).status).toBe('error')
  })

  it('Skip is refused while Claude is answering', async () => {
    let release: () => void = () => undefined
    const backend = new FakeBackend([
      poseStep(),
      () =>
        new Promise((r) => {
          release = () => r({ sessionId: 'sdk' })
        })
    ])
    const r = runner(backend)
    await r.start(sid)
    const open = practice.openProblem(sid)!
    const answering = r.answerProblem(sid, open.id, { choiceIndex: 0 })
    await new Promise((x) => setTimeout(x, 10))
    await expect(r.skipProblem(sid)).rejects.toThrow('Claude is still answering.')
    expect(practice.get(open.id)!.endedAt).toBeFalsy()
    release()
    await answering.catch(() => undefined)
  })

  it('Retry after a stopped or failed turn still asks for a missing verdict', async () => {
    const backend = new FakeBackend([
      poseStep(),
      async () => {
        throw new Error('network down') // the same path as Stop
      },
      say('Looks right to me.'), // the retried turn ends with no verdict…
      verdictStep({ verdict: 'right', whatWorked: 'Read the coefficients.' }) // …so it is asked for
    ])
    const r = runner(backend)
    await r.start(sid)
    const open = practice.openProblem(sid)!
    await r.answerProblem(sid, open.id, { choiceIndex: 0 }).catch(() => undefined)
    expect(sessions.getTurnState(sid).status).toBe('error')
    await r.retry(sid)
    expect(backend.calls).toHaveLength(4)
    expect(backend.calls[3].text).toMatch(/problem_verdict/)
    expect(practice.get(open.id)!.endedAt).toBeTruthy()
  })
})

describe('reviews', () => {
  it('a verdict in ordinary practice reschedules the ideas it tested', async () => {
    const backend = new FakeBackend([
      poseStep(),
      verdictStep({ verdict: 'right', whatWorked: 'Read the coefficients.' })
    ])
    const r = runner(backend)
    await r.start(sid)
    await r.answerProblem(sid, practice.openProblem(sid)!.id, { choiceIndex: 0 })
    expect(reviews.states().get(1)).toMatchObject({ intervalDays: 14, lastVerdict: 'right' })
  })

  it('in a review: no hints, one problem per idea, and only answered ideas are rescheduled', async () => {
    const rid = sessions.createSession(
      'Review of 2 fading ideas',
      'sonnet',
      'medium',
      'practice',
      [1, 2],
      {
        review: true
      }
    ).id
    let hint: { isError?: boolean } | undefined
    const backend = new FakeBackend([
      async (req) => {
        expect(req.text).toContain('[Review]')
        const r = await req.onToolCall('pose_problem', { ...posed, targetIds: [1] })
        expect(r.isError).toBeFalsy()
        return { sessionId: 'sdk' }
      },
      async (req) => {
        hint = await req.onToolCall('give_hint', { level: 1, text: 'Look again.' })
        const r = await req.onToolCall('problem_verdict', {
          verdict: 'wrong',
          firstBreak: 'Took the constant.'
        })
        expect(r.isError).toBeFalsy()
        return { sessionId: 'sdk' }
      }
    ])
    const r = runner(backend)
    await r.start(rid)
    await r.answerProblem(rid, practice.openProblem(rid)!.id, { choiceIndex: 1 })
    expect(hint?.isError).toBe(true)
    expect(reviews.states().get(1)).toMatchObject({ intervalDays: 3, lastVerdict: 'wrong' })
    // He leaves now: idea 2 was never asked, so it is still fading.
    expect(reviews.states().has(2)).toBe(false)
    expect(reviews.fading('2026-12-10')).toContain(2)
  })

  it('an idea deleted mid-review drops out, so the review can still finish', async () => {
    const rid = sessions.createSession(
      'Review of 2 fading ideas',
      'sonnet',
      'medium',
      'practice',
      [1, 2],
      {
        review: true
      }
    ).id
    let done: { isError?: boolean } | undefined
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('pose_problem', { ...posed, targetIds: [1] })
        return { sessionId: 'sdk' }
      },
      verdictStep({ verdict: 'right', whatWorked: 'Read the coefficients.' }),
      async (req) => {
        expect(req.text).toContain('Stage: finish')
        done = await req.onToolCall('practice_done', { summary: 'One idea held.' })
        return { sessionId: 'sdk' }
      }
    ])
    const r = runner(backend)
    await r.start(rid)
    db.prepare('DELETE FROM propositions WHERE id = 2').run()
    await r.answerProblem(rid, practice.openProblem(rid)!.id, { choiceIndex: 0 })
    await r.nextProblem(rid)
    expect(done?.isError).toBeFalsy()
  })

  it('once every idea has had its question, a review takes no more questions', async () => {
    const rid = sessions.createSession('Review of one idea', 'sonnet', 'medium', 'practice', [1], {
      review: true
    }).id
    let again: { isError?: boolean } | undefined
    let done: { isError?: boolean } | undefined
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('pose_problem', { ...posed, targetIds: [1] })
        return { sessionId: 'sdk' }
      },
      async (req) => {
        expect(req.text).toMatch(/practice_done/)
        again = await req.onToolCall('pose_problem', { ...posed, targetIds: [1] })
        done = await req.onToolCall('practice_done', { summary: 'Skipped the one idea.' })
        return { sessionId: 'sdk' }
      }
    ])
    const r = runner(backend)
    await r.start(rid)
    await r.skipProblem(rid)
    expect(again?.isError).toBe(true)
    expect(done?.isError).toBeFalsy()
  })

  it("only the session's own ideas are rescheduled, and free practice reschedules none", async () => {
    // A review of ideas 1 and 2 whose question Claude also tagged with idea 3.
    const rid = sessions.createSession(
      'Review of 2 fading ideas',
      'sonnet',
      'medium',
      'practice',
      [1, 2],
      {
        review: true
      }
    ).id
    const tagged = (ids: number[]): Step => poseStep({ targetIds: ids })
    let r = runner(
      new FakeBackend([tagged([1, 3]), verdictStep({ verdict: 'right', whatWorked: 'Yes.' })])
    )
    await r.start(rid)
    await r.answerProblem(rid, practice.openProblem(rid)!.id, { choiceIndex: 0 })
    expect(reviews.states().has(1)).toBe(true)
    expect(reviews.states().has(3)).toBe(false)
    // Practice on a topic he typed has no ideas of its own: Claude's guess moves nothing.
    const free = sessions.createSession(
      'Integration by parts',
      'sonnet',
      'medium',
      'practice',
      []
    ).id
    r = runner(
      new FakeBackend([tagged([2]), verdictStep({ verdict: 'right', whatWorked: 'Yes.' })])
    )
    await r.start(free)
    await r.answerProblem(free, practice.openProblem(free)!.id, { choiceIndex: 0 })
    expect(reviews.states().has(2)).toBe(false)
  })

  it('the practice instructions explain how a review runs', () => {
    const tools = new PracticeTools({ practice, sessions, emit: () => undefined, ideas: () => [] })
    expect(tools.systemPrompt).toContain('[Review]')
    expect(tools.systemPrompt).toMatch(/one short problem/i)
  })
})

describe('practice in a persona (tutor personas 2026-12-03)', () => {
  it('practice as an examiner at exam pace sends the practice prompt with both', async () => {
    const p = sessions.createSession('Planes', 'sonnet', 'medium', 'practice', [1], {
      persona: 'examiner|exam-pace'
    })
    const backend = new FakeBackend([poseStep()])
    await runner(backend, personaLibrary().lib).start(p.id)
    expect(backend.calls[0].systemPrompt).toBe(
      withPersona('PRACTICE', builtInPersona('examiner'), 'practice', builtInPersona('exam-pace'))
    )
  })
})

describe('ending practice in Russian', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('his end message is in Russian, and ends the session', async () => {
    setMainI18n(makeI18n('ru'))
    const results: string[] = []
    const tryDone: Step = async (req) => {
      results.push((await req.onToolCall('practice_done', { summary: 'All good.' })).text)
      return { sessionId: 'sdk' }
    }
    const backend = new FakeBackend([poseStep(), tryDone])
    const r = runner(backend)
    await r.start(sid)
    await r.endPractice(sid)
    const mine = sessions.listMessages(sid).filter((m) => m.role === 'learner')
    expect(mine.at(-1)?.markdown).toBe('Я хочу на этом закончить практику.')
    expect(sessions.getSession(sid)!.phase).toBe('done')
  })

  it('a Russian end message still counts once the app is back in English', () => {
    sessions.appendMessage(sid, 'learner', 'Я хочу на этом закончить практику.')
    const tools = new PracticeTools({
      practice,
      sessions,
      emit: () => undefined,
      ideas: () => [],
      systemPrompt: 'PRACTICE',
      reviews,
      today: () => '2026-12-10'
    })
    expect(tools.heEnded(sid)).toBe(true)
  })
})

describe('one persona per turn (teaching quality 2026-12-05)', () => {
  const count = (s: string, x: string): number => s.split(x).length - 1

  it('a practice turn has one marker and one pace, and no teaching voice', async () => {
    const p = sessions.createSession('Planes', 'sonnet', 'medium', 'practice', [1], {
      persona: 'exam-coach'
    })
    const backend = new FakeBackend([poseStep()])
    // No systemPrompt overrides: the real prompts, writing rules included, are used.
    await new TurnRunner({
      repo: sessions,
      backend,
      emit: (u) => updates.push(u),
      personas: personaLibrary().lib,
      practice: new PracticeTools({
        practice,
        sessions,
        emit: (u) => updates.push(u),
        ideas: (ids) => ids.map((id) => ({ id, text: `Idea ${id}` })),
        reviews,
        today: () => '2026-12-10'
      })
    }).start(p.id)
    const prompt = backend.calls[0].systemPrompt
    expect(prompt).toContain('# How to write')
    expect(count(prompt, 'Teaching persona:')).toBe(0)
    expect(count(prompt, '<marker>')).toBe(1)
    expect(count(prompt, '<pace>')).toBe(1)
  })
})
