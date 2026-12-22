import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest
} from '../../src/main/engine/model-backend'
import { gradeLocally, TurnRunner, type TurnRunnerDeps } from '../../src/main/engine/turn-runner'
import { LESSON_LENGTH_AGAIN } from '../../src/core/engine/turn-input'
import { LESSON_LENGTH_LINE } from '../../src/core/study/sitting'
import type { Check, Session } from '../../src/core/types'
import type { Hit } from '../../src/core/library/format'
import { CHECK_WAITING_ERROR } from '../../src/core/engine/validate-tools'
import type { TurnUpdate } from '../../src/shared/ipc'
import type { TurnResult } from '../../src/main/engine/model-backend'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { CATALOG } from '../../src/core/subjects/catalog'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withPersona } from '../../src/core/personas/persona'
import { builtInPersona } from '../../src/main/engine/personas'
import { personaLibrary } from '../fixtures/persona-library'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'

type Step = (req: TurnRequest) => Promise<TurnResult>

class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  push(...steps: Step[]): void {
    this.script.push(...steps)
  }
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

const choiceCheck = {
  words: 'Try this one.',
  kind: 'choice',
  prompt: 'Which vector is normal to 2x - y + 3z = 5?',
  options: ['(2, -1, 3)', '(5, 0, 0)'],
  correctIndex: 0,
  explanation: 'The coefficients.'
}

/** A scripted turn: some text, then one check. */
const textThenCheck =
  (text: string, sessionId = 'sdk1'): Step =>
  async (req) => {
    req.onText(text)
    const r = await req.onToolCall('ask_check', choiceCheck)
    expect(r.isError).toBeFalsy()
    return { sessionId }
  }

let repo: SessionsRepo
let db: ReturnType<typeof openDatabase>
let updates: TurnUpdate[]
const makeRunner = (backend: ModelBackend): TurnRunner =>
  new TurnRunner({ repo, backend, emit: (u) => updates.push(u), systemPrompt: 'SYSTEM' })

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  updates = []
})

describe('first turn', () => {
  it('stores the goal and teacher text, poses the check, and remembers the SDK session', async () => {
    const s = repo.createSession('Distance from a point to a plane', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Let me see where you are.')])
    await makeRunner(backend).start(s.id)

    expect(backend.calls[0].job.kind).toBe('lesson') // every Claude run names its job
    expect(backend.calls[0].text).toContain('[Phase: probing]')
    expect(backend.calls[0].text).toContain('Distance from a point to a plane')
    expect(backend.calls[0].resumeId).toBeNull()
    expect(backend.calls[0].systemPrompt).toBe('SYSTEM')

    const msgs = repo.listMessages(s.id)
    expect(msgs.map((m) => [m.role, m.markdown])).toEqual([
      ['learner', 'Distance from a point to a plane'],
      // Text written before the check, then the words that came inside it.
      ['teacher', 'Let me see where you are.\n\nTry this one.']
    ])
    const pending = repo.pendingCheck(s.id)!
    expect(pending.messageSeq).toBe(2)
    expect(repo.getTurnState(s.id)).toEqual({
      sessionId: s.id,
      status: 'idle',
      pendingCheckId: pending.id
    })
    expect(repo.getSession(s.id)!.sdkSessionId).toBe('sdk1')
    expect(updates.map((u) => u.kind)).toEqual(
      expect.arrayContaining(['text-delta', 'check', 'state'])
    )
  })

  it("runs the turn on the lesson's model and effort", async () => {
    const s = repo.createSession('Goal', 'opus', 'low')
    const backend = new FakeBackend([textThenCheck('Hi')])
    await makeRunner(backend).start(s.id)
    expect(backend.calls[0].model).toBe('opus')
    expect(backend.calls[0].effort).toBe('low')
  })

  it('refuses to start a session twice', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const runner = makeRunner(new FakeBackend([textThenCheck('Hi')]))
    await runner.start(s.id)
    await expect(runner.start(s.id)).rejects.toThrow()
  })
})

describe('answering', () => {
  it('saves and grades the answer before calling Claude, and keeps it when Claude fails', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const check = repo.pendingCheck(s.id)!

    backend.push(async () => {
      throw new BackendError('signed-out', 'authentication_failed')
    })
    await runner.answer(s.id, check.id, {
      choiceIndex: 0,
      confidence: 80,
      thinking: 'coefficients'
    })

    const saved = repo.getCheck(check.id)!
    expect(saved.answer).toEqual({ choiceIndex: 0, confidence: 80, thinking: 'coefficients' })
    expect(saved.verdict).toBe('correct')
    const state = repo.getTurnState(s.id)
    expect(state.status).toBe('error')
    expect(state.error).toContain('claude auth login')
    expect(backend.calls[1].text).toContain('Answer: (2, -1, 3)')
    expect(backend.calls[1].resumeId).toBe('sdk1')
  })

  it('grades a wrong choice as incorrect', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1'), textThenCheck('Q2')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const check = repo.pendingCheck(s.id)!
    await runner.answer(s.id, check.id, { choiceIndex: 1, confidence: 95 })
    expect(repo.getCheck(check.id)!.verdict).toBe('incorrect')
  })

  it('rejects answering a check that is not the pending one, and answering twice', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1'), textThenCheck('Q2')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const check = repo.pendingCheck(s.id)!
    await expect(runner.answer(s.id, 'nope', { choiceIndex: 0, confidence: 50 })).rejects.toThrow()
    await runner.answer(s.id, check.id, { choiceIndex: 0, confidence: 50 })
    await expect(
      runner.answer(s.id, check.id, { choiceIndex: 0, confidence: 50 })
    ).rejects.toThrow()
  })
})

describe('retry', () => {
  it('re-runs the failed turn once, without duplicating anything', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        req.onText('half a sentence')
        await req.onToolCall('ask_check', choiceCheck)
        throw new BackendError('busy', 'overloaded')
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    // The failed turn's partial text and check were rolled back.
    expect(repo.listMessages(s.id).map((m) => m.role)).toEqual(['learner'])
    expect(repo.listChecks(s.id)).toHaveLength(0)
    expect(repo.getTurnState(s.id).status).toBe('error')

    backend.push(textThenCheck('Proper start'))
    await runner.retry(s.id)
    expect(backend.calls[1].text).toBe(backend.calls[0].text)
    expect(repo.listMessages(s.id).map((m) => m.markdown)).toEqual([
      'Goal',
      'Proper start\n\nTry this one.'
    ])
    expect(repo.listChecks(s.id)).toHaveLength(1)
    expect(repo.getTurnState(s.id).status).toBe('idle')
  })

  it('refuses to retry when nothing failed', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const runner = makeRunner(new FakeBackend([textThenCheck('Q')]))
    await runner.start(s.id)
    await expect(runner.retry(s.id)).rejects.toThrow()
  })
})

describe('resume failure', () => {
  it('replays the stored transcript in a fresh session', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('First question')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const check = repo.pendingCheck(s.id)!
    backend.push(
      async () => {
        throw new BackendError('resume-failed', 'No conversation found')
      },
      textThenCheck('Back on track', 'sdk2')
    )
    await runner.answer(s.id, check.id, { choiceIndex: 0, confidence: 70 })
    expect(backend.calls[2].resumeId).toBeNull()
    expect(backend.calls[2].text).toMatch(/interrupted/i)
    expect(backend.calls[2].text).toContain('Teacher: First question')
    expect(repo.getSession(s.id)!.sdkSessionId).toBe('sdk2')
    expect(repo.getTurnState(s.id).status).toBe('idle')
  })
})

describe('tool misuse', () => {
  it('drops any text written after the check is posed (found in the live test)', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Average speed is the gradient of the chord.')
        await req.onToolCall('ask_check', choiceCheck)
        req.onText('\n\nThe check is waiting for your answer.')
        return { sessionId: 'x' }
      }
    ])
    await makeRunner(backend).start(s.id)
    const teacher = repo.listMessages(s.id).filter((m) => m.role === 'teacher')
    expect(teacher.map((m) => m.markdown)).toEqual([
      'Average speed is the gradient of the chord.\n\nTry this one.'
    ])
  })

  it('refuses a second check in one turn and keeps only the first', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    let second: { text: string; isError?: boolean } | undefined
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('ask_check', choiceCheck)
        second = await req.onToolCall('ask_check', {
          ...choiceCheck,
          prompt: 'Another'
        })
        return { sessionId: 'x' }
      }
    ])
    await makeRunner(backend).start(s.id)
    expect(second).toEqual({ text: CHECK_WAITING_ERROR, isError: true })
    expect(repo.listChecks(s.id)).toHaveLength(1)
  })

  it('leaves nothing pending when a turn ends without a question (he can use the message box)', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Here is a thought, but no question.')
        return { sessionId: 'x' }
      }
    ])
    await makeRunner(backend).start(s.id)
    expect(repo.pendingCheck(s.id)).toBeNull()
    expect(repo.getTurnState(s.id).status).toBe('idle')
  })
})

describe('a turn that gives him nothing is a failure (review 2026-12-17)', () => {
  it('fails a turn with no words and no call, undoes it, and lets Retry run it again', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        req.onText('  \n')
        return { sessionId: 'x' }
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const state = repo.getTurnState(s.id)
    expect(state.status).toBe('error')
    expect(state.errorCode).toBe('other')
    expect(state.error).toBe('The tutor sent no reply. Press Retry to try again.')
    expect(repo.listMessages(s.id).map((m) => m.role)).toEqual(['learner'])

    backend.push(textThenCheck('Proper start'))
    await runner.retry(s.id)
    expect(repo.getTurnState(s.id).status).toBe('idle')
  })

  it('fails a turn whose only calls were refused', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        const r = await req.onToolCall('no_such_tool', {})
        expect(r.isError).toBe(true)
        return { sessionId: 'x' }
      }
    ])
    await makeRunner(backend).start(s.id)
    expect(repo.getTurnState(s.id).status).toBe('error')
    expect(repo.listMessages(s.id).map((m) => m.role)).toEqual(['learner'])
  })

  it('accepts a turn that only calls a tool (a check with its words, no text around it)', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'x' }
      }
    ])
    await makeRunner(backend).start(s.id)
    expect(repo.getTurnState(s.id).status).toBe('idle')
    expect(repo.pendingCheck(s.id)).not.toBeNull()
  })
})

const probeArgs = {
  goal: 'g',
  strands: [{ name: 'Vectors', floor: 'f', ceiling: 'c', misconceptions: [], buildFrom: 'b' }]
}
const planArgs = {
  nodes: [
    { id: 'n1', title: 'Normals', dependsOn: [] },
    { id: 'n2', title: 'Projection', dependsOn: ['n1'] }
  ]
}

/** One turn that finishes probing and draws the plan, then tries to start teaching at once. */
const probeAndPlan: Step = async (req) => {
  await req.onToolCall('probe_done', probeArgs)
  await req.onToolCall('set_plan', planArgs)
  const early = await req.onToolCall('set_current_node', { id: 'n1' })
  expect(early.isError).toBe(true)
  req.onText('Here is the route. Tell me if you want it changed.')
  return { sessionId: 'x' }
}

describe('probe → plan, then the plan waits for him', () => {
  it('records probe and plan, stays in planning, and marks where planning began', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    await makeRunner(new FakeBackend([probeAndPlan])).start(s.id)
    const got = repo.getSession(s.id)!
    expect(got.phase).toBe('planning')
    expect(got.probe?.strands[0].name).toBe('Vectors')
    expect(got.currentNodeId).toBeNull()
    expect(got.plan?.map((n) => n.status)).toEqual(['todo', 'todo'])
    expect(repo.pendingCheck(s.id)).toBeNull()
    const dividers = repo.listMessages(s.id).filter((m) => m.role === 'divider')
    expect(dividers.map((m) => m.markdown)).toEqual(['planning'])
  })

  it('his reply starts teaching: phase moves first, and a teaching divider is added', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      probeAndPlan,
      async (req) => {
        expect((await req.onToolCall('set_current_node', { id: 'n1' })).isError).toBeFalsy()
        req.onText('Normals first.')
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'y' }
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')

    expect(backend.calls[1].text).toContain('[Phase: teaching]')
    expect(backend.calls[1].text).toContain('He has seen the plan')
    const got = repo.getSession(s.id)!
    expect(got.phase).toBe('teaching')
    expect(got.currentNodeId).toBe('n1')
    const roles = repo.listMessages(s.id).map((m) => (m.role === 'divider' ? m.markdown : m.role))
    expect(roles).toEqual(['learner', 'planning', 'teacher', 'learner', 'teaching', 'teacher'])
  })

  it('a teaching lesson whose last three checks were explain is told to vary', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      probeAndPlan,
      async (req) => {
        await req.onToolCall('set_current_node', { id: 'n1' })
        req.onText('Normals first.')
        return { sessionId: 'y' }
      },
      async (req) => {
        req.onText('Next.')
        return { sessionId: 'y' }
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')
    // Teaching checks belong to a plan step, as ask_check records them while teaching.
    for (let i = 0; i < 3; i++)
      repo.addCheck({
        sessionId: s.id,
        messageSeq: i + 1,
        kind: 'explain',
        nodeId: 'n1',
        prompt: `Why ${i}?`
      })
    await runner.message(s.id, 'Carry on.')
    expect(backend.calls.at(-1)?.text).toContain('Your last three checks were all `explain`')
  })

  it('moving on splits the turn: the sentence about his answer stays apart from the new step', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      probeAndPlan,
      async (req) => {
        await req.onToolCall('set_current_node', { id: 'n1' })
        req.onText('Normals first.')
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'y' }
      },
      async (req) => {
        req.onText('Right, that is the normal.')
        await req.onToolCall('set_current_node', { id: 'n2' })
        req.onText('Now the distance.')
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'y' }
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')
    const first = repo.pendingCheck(s.id)!
    await runner.answer(s.id, first.id, { choiceIndex: 0 })
    const teacher = repo
      .listMessages(s.id)
      .filter((m) => m.role === 'teacher')
      .slice(-2)
    expect(teacher.map((m) => m.markdown)).toEqual([
      'Right, that is the normal.',
      'Now the distance.\n\nTry this one.'
    ])
    const checks = repo.listChecks(s.id)
    expect(checks.at(-1)!.messageSeq).toBe(teacher[1].seq)
  })

  it('picking a step on the map: the step left goes back to do, and the turn starts on the chosen one', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const branching = {
      nodes: [
        { id: 'n1', title: 'Normals', dependsOn: [] },
        { id: 'n2', title: 'Lines', dependsOn: [] },
        { id: 'n3', title: 'Distance', dependsOn: ['n1', 'n2'] }
      ]
    }
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('probe_done', probeArgs)
        await req.onToolCall('set_plan', branching)
        return { sessionId: 'y' }
      },
      async (req) => {
        await req.onToolCall('set_current_node', { id: 'n1' })
        req.onText('Normals first.')
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'y' }
      },
      async (req) => {
        await req.onToolCall('set_current_node', { id: 'n2' })
        req.onText('Lines, then.')
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'y' }
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')
    const waiting = repo.pendingCheck(s.id)!

    // A step whose earlier steps are not done is closed, and so is one that is not in the plan.
    await expect(runner.jump(s.id, 'n3')).rejects.toThrow(/not open/)
    await expect(runner.jump(s.id, 'zz')).rejects.toThrow(/not open/)

    await runner.jump(s.id, 'n2')
    const plan = repo.getSession(s.id)!.plan!
    expect(plan.map((n) => n.status)).toEqual(['todo', 'current', 'todo'])
    expect(repo.getCheck(waiting.id)!.answer).toEqual({ skipped: true })
    expect(backend.calls.at(-1)?.text).toContain('chose the step "Lines" (n2)')
    expect(backend.calls.at(-1)?.text).toContain('He set aside the question')
    const mine = repo.listMessages(s.id).filter((m) => m.role === 'learner')
    expect(mine.at(-1)!.markdown).toBe('Take me to “Lines”.')
    // The next header reminds the teacher of the step that still waits.
    await runner.message(s.id, 'Go on.').catch(() => undefined)
    expect(backend.calls.at(-1)?.text).toContain('Earlier steps still to do: Normals (n1)')
  })

  it('an answer to a question asked during the pause also starts teaching', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('probe_done', probeArgs)
        await req.onToolCall('set_plan', planArgs)
        await req.onToolCall('ask_question', {
          words: 'Here is the next one.',
          question: 'Does this route suit you?'
        })
        return { sessionId: 'x' }
      },
      textThenCheck('Off we go.')
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { text: 'Yes' })
    expect(repo.getSession(s.id)!.phase).toBe('teaching')
    expect(backend.calls[1].text).toContain('[Phase: teaching]')
  })

  it('a failed first teaching turn is undone back to the waiting plan', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      probeAndPlan,
      async () => {
        throw new BackendError('network', 'offline')
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')
    expect(repo.getTurnState(s.id).status).toBe('error')
    // His message stays (Retry re-sends it); the phase change is undone with the turn.
    expect(repo.getSession(s.id)!.phase).toBe('planning')
  })
})

describe('restart', () => {
  it('a new runner over the same database sees the same pending check and can continue', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    await makeRunner(new FakeBackend([textThenCheck('Q1')])).start(s.id)
    const pending = repo.pendingCheck(s.id)!

    const backend2 = new FakeBackend([textThenCheck('Q2', 'sdk1')])
    const runner2 = makeRunner(backend2)
    expect(repo.pendingCheck(s.id)!.id).toBe(pending.id)
    await runner2.answer(s.id, pending.id, { choiceIndex: 0, confidence: 60 })
    expect(backend2.calls[0].resumeId).toBe('sdk1')
    expect(repo.pendingCheck(s.id)!.prompt).toBe(choiceCheck.prompt)
  })
})

describe('quitting mid-turn', () => {
  it('on next launch, undoes the half-finished turn and offers Retry', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const runner = makeRunner(new FakeBackend([textThenCheck('Q1')]))
    await runner.start(s.id)
    const check = repo.pendingCheck(s.id)!

    // Simulate the app being quit while Claude was writing turn 2: the answer is saved,
    // half a teacher message and a probe are written, and the turn never finishes.
    let release: () => void = () => {}
    const hung = new FakeBackend([
      (req) => {
        req.onText('Half a thou')
        void req.onToolCall('probe_done', {
          goal: 'g',
          strands: [{ name: 'n', floor: 'f', ceiling: 'c', misconceptions: [], buildFrom: 'b' }]
        })
        return new Promise(() => {
          release = () => {}
        })
      }
    ])
    void makeRunner(hung).answer(s.id, check.id, { choiceIndex: 0, confidence: 80 })
    await new Promise((r) => setTimeout(r, 10))
    release()
    expect(repo.getTurnState(s.id).status).toBe('running')

    // Next launch: a new runner recovers.
    const backend = new FakeBackend([textThenCheck('Back again', 'sdk9')])
    const fresh = makeRunner(backend)
    fresh.recoverInterrupted()
    const state = repo.getTurnState(s.id)
    expect(state.status).toBe('error')
    expect(state.error).toMatch(/closed/i)
    expect(repo.listMessages(s.id).map((m) => m.markdown)).toEqual(['Goal', 'Q1\n\nTry this one.'])
    expect(repo.getSession(s.id)!.phase).toBe('probing')
    expect(repo.getSession(s.id)!.probe).toBeNull()
    expect(repo.getCheck(check.id)!.answer).toEqual({ choiceIndex: 0, confidence: 80 })

    // Claude's own copy may hold the half turn, so Retry rebuilds context from our transcript.
    await fresh.retry(s.id)
    expect(backend.calls[0].resumeId).toBeNull()
    expect(backend.calls[0].text).toContain('Teacher: Q1')
    expect(backend.calls[0].text).toContain('Answer: (2, -1, 3)')
    expect(repo.getTurnState(s.id).status).toBe('idle')
    expect(repo.getSession(s.id)!.sdkSessionId).toBe('sdk9')
  })

  it('a failed turn also stops trusting the old Claude session', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const check = repo.pendingCheck(s.id)!
    backend.push(async (req) => {
      await req.onToolCall('ask_check', choiceCheck)
      throw new BackendError('busy', 'overloaded')
    })
    await runner.answer(s.id, check.id, { choiceIndex: 0, confidence: 80 })
    backend.push(textThenCheck('Q2', 'sdk3'))
    await runner.retry(s.id)
    expect(backend.calls[2].resumeId).toBeNull()
    expect(backend.calls[2].text).toContain('Teacher: Q1')
  })
})

/** A step that stays "running" until release() is called, then poses a check. */
function heldStep(): { step: Step; release: () => void; started: Promise<void> } {
  let release!: () => void
  let markStarted!: () => void
  const started = new Promise<void>((r) => (markStarted = r))
  const gate = new Promise<void>((r) => (release = r))
  const step: Step = async (req) => {
    markStarted()
    await Promise.race([
      gate,
      new Promise<void>((_, reject) =>
        req.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      )
    ])
    await req.onToolCall('ask_check', choiceCheck)
    return { sessionId: 'sdk2' }
  }
  return { step, release, started }
}

describe('free messages', () => {
  it('a message with a graded check waiting sets the check aside and sends his words', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1'), textThenCheck('Sure.')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const pending = repo.pendingCheck(s.id)!

    await runner.message(s.id, 'The question does not load')

    const set = repo.getCheck(pending.id)!
    expect(set.answer).toEqual({ skipped: true })
    expect(set.verdict ?? null).toBeNull()
    expect(backend.calls[1].text).toContain('He set aside the question')
    expect(backend.calls[1].text).toContain('The question does not load')
    const learner = repo.listMessages(s.id).filter((m) => m.role === 'learner')
    expect(learner.at(-1)?.markdown).toBe('The question does not load')
  })

  it('a message while an open question waits becomes his answer to it', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('ask_question', {
          words: 'Here is the next one.',
          question: 'How deep should we go?'
        })
        return { sessionId: 'a' }
      },
      textThenCheck('OK.')
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const q = repo.pendingCheck(s.id)!
    await runner.message(s.id, 'Deep, with code')
    expect(repo.getCheck(q.id)!.answer).toEqual({ text: 'Deep, with code' })
    expect(backend.calls[1].text).toContain('Answer: Deep, with code')
  })

  it('queues messages typed while Claude answers and sends them together afterwards', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const held = heldStep()
    const backend = new FakeBackend([held.step, textThenCheck('Got both.')])
    const runner = makeRunner(backend)
    const first = runner.start(s.id)
    await held.started

    await runner.message(s.id, 'one')
    await runner.message(s.id, 'two')
    expect(updates.filter((u) => u.kind === 'queued').at(-1)?.data).toEqual(['one', 'two'])
    expect(backend.calls).toHaveLength(1)

    held.release()
    await first
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[1].text).toContain('one\n\ntwo')
    expect(updates.filter((u) => u.kind === 'queued').at(-1)?.data).toEqual([])
  })
})

describe('words left waiting by a failed turn (0.3.1)', () => {
  it('go out with his next message, in order, and never on their own later', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    let fail!: () => void
    let began!: () => void
    const started = new Promise<void>((r) => (began = r))
    const backend = new FakeBackend([
      () =>
        new Promise((_, no) => {
          fail = () => no(new Error('network down'))
          began()
        }),
      textThenCheck('Both.'),
      textThenCheck('Extra.')
    ])
    const runner = makeRunner(backend)
    const first = runner.start(s.id)
    await started
    await runner.message(s.id, 'typed meanwhile')
    fail()
    await first
    expect(repo.getTurnState(s.id).status).toBe('error')
    await runner.message(s.id, 'typed after')
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[1].text).toContain('typed meanwhile\n\ntyped after')
    expect(updates.filter((u) => u.kind === 'queued').at(-1)?.data).toEqual([])
  })

  it('quitting stops every turn and waits until it is undone', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const held = heldStep()
    const runner = makeRunner(new FakeBackend([held.step]))
    const first = runner.start(s.id)
    await held.started
    expect(runner.busy).toBe(true)
    await runner.stopAll()
    expect(runner.busy).toBe(false)
    await first
    expect(repo.getTurnState(s.id).status).toBe('error')
  })
})

describe('stop', () => {
  it('cancels the running turn, undoes it, and offers Retry', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const held = heldStep()
    const backend = new FakeBackend([held.step])
    const runner = makeRunner(backend)
    const first = runner.start(s.id)
    await held.started
    runner.stop(s.id)
    await first

    const t = repo.getTurnState(s.id)
    expect(t.status).toBe('error')
    expect(t.error).toMatch(/stopped/i)
    expect(repo.listChecks(s.id)).toHaveLength(0)
  })

  it('with messages queued, sends them straight away instead', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const held = heldStep()
    const backend = new FakeBackend([held.step, textThenCheck('Changing course.')])
    const runner = makeRunner(backend)
    const first = runner.start(s.id)
    await held.started
    await runner.message(s.id, 'Wait, I meant neural networks')
    runner.stop(s.id)
    await first

    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[1].text).toContain('Wait, I meant neural networks')
    expect(repo.getTurnState(s.id).status).toBe('idle')
  })

  it('stopping before a delete drops queued messages and waits until the turn has ended', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const held = heldStep()
    const backend = new FakeBackend([held.step, textThenCheck('Should never run.')])
    const runner = makeRunner(backend)
    const first = runner.start(s.id)
    await held.started
    await runner.message(s.id, 'One more thing')
    await runner.stopAndWait(s.id)

    expect(runner.isRunning(s.id)).toBe(false)
    expect(backend.calls).toHaveLength(1)
    await first
  })

  it('stopAndWait returns at once when nothing is running', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    await expect(makeRunner(new FakeBackend([])).stopAndWait(s.id)).resolves.toBeUndefined()
  })

  it('does nothing when no turn is running', () => {
    const s = repo.createSession('Goal', 'sonnet')
    expect(() => makeRunner(new FakeBackend([])).stop(s.id)).not.toThrow()
  })
})

describe('checks tied to plan nodes', () => {
  it('stores purpose and node, defaulting the node to the one being taught', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    repo.updateSession(s.id, {
      phase: 'teaching',
      probe: probeArgs,
      plan: planArgs.nodes.map((n) => ({ ...n, status: n.id === 'n1' ? 'current' : 'todo' })),
      currentNodeId: 'n1'
    })
    repo.appendMessage(s.id, 'learner', 'Goal')
    repo.appendMessage(s.id, 'teacher', 'earlier')
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('ask_check', {
          ...choiceCheck,
          purpose: 'predict'
        })
        return { sessionId: 'a' }
      }
    ])
    await makeRunner(backend).message(s.id, 'go on')
    const c = repo.pendingCheck(s.id)!
    expect(c.purpose).toBe('predict')
    expect(c.nodeId).toBe('n1')
  })
})

describe('side questions reach the teacher', () => {
  it('passes finished side exchanges to the next turn once, marked delivered only on success', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const t = repo.createSideThread(s.id, 2, 'shadow on n')
    const ex = repo.addExchange(t.id, 'What is a shadow here?')
    repo.updateExchange(ex.id, { answer: 'The projection.', status: 'done' })

    backend.push(async () => {
      throw new BackendError('network', 'offline')
    })
    await runner.message(s.id, 'next')
    expect(backend.calls[1].text).toContain('What is a shadow here?')
    expect(repo.undeliveredExchanges(s.id)).toHaveLength(1) // failed: not delivered yet

    backend.push(textThenCheck('Got it.'))
    await runner.retry(s.id)
    expect(backend.calls[2].text.match(/What is a shadow here\?/g)).toHaveLength(1)
    expect(repo.undeliveredExchanges(s.id)).toHaveLength(0)
  })
})

describe('what he did inside visuals reaches the teacher', () => {
  const activity = {
    asks: [
      { q: 'More or less than the area?', tries: [{ a: 'less', right: false }], shown: false }
    ],
    controls: [{ name: 'n', label: 'Rectangles', tried: ['4', '8', '20'], last: '20' }],
    replays: 0
  }
  const store = (id: string, run: string, at: number, a: object = activity): void =>
    repo.setDemoAnswers(id, JSON.stringify({ runs: [{ run, at, activity: a }], told: null }))

  it('rides with his next turn once, as exploration, and only after the turn succeeds', async () => {
    const s = repo.createSession('Integrals', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const d = repo.addDemo({ sessionId: s.id, messageSeq: 2, title: 'Riemann sum', brief: 'b' })
    repo.updateDemo(d.id, { status: 'done', html: '<p></p>' })
    const seen = repo.addDemo({ sessionId: s.id, messageSeq: 2, title: 'Only looked', brief: 'b' })
    repo.updateDemo(seen.id, { status: 'done', html: '<p></p>' })
    store(d.id, 'r1', 1)

    backend.push(async () => {
      throw new BackendError('network', 'offline')
    })
    await runner.message(s.id, 'next')
    const sent = backend.calls[1].text
    expect(sent).toContain('In the visuals, so far (exploration only, low weight')
    expect(sent).toContain(
      '- "Riemann sum": answered "More or less than the area?" with "less" (the visual marked it wrong); Rectangles (n): stopped at 3 settings (4, 8, 20), left at 20.'
    )
    expect(sent).not.toContain('Only looked')

    backend.push(textThenCheck('Got it.'))
    await runner.retry(s.id)
    expect(backend.calls[2].text.match(/Riemann sum/g)).toHaveLength(1)

    // Told once: the next turn says nothing until he does something new.
    backend.push(textThenCheck('Next.'))
    await runner.message(s.id, 'and now?')
    expect(backend.calls[3].text).not.toContain('In the visuals')
    store(d.id, 'r2', 2, {
      ...activity,
      asks: [],
      controls: [],
      replays: 0,
      steps: { reached: 3, of: 4 }
    })
    // Something new: the visual's story is told again.
    backend.push(textThenCheck('Again.'))
    await runner.message(s.id, 'ok')
    expect(backend.calls[4].text).toContain('"Riemann sum": went to step 3 of 4.')
  })

  it('nothing is ever scored from it', async () => {
    const s = repo.createSession('Integrals', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1'), textThenCheck('Q2')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    const d = repo.addDemo({ sessionId: s.id, messageSeq: 2, title: 'Riemann sum', brief: 'b' })
    repo.updateDemo(d.id, { status: 'done', html: '<p></p>' })
    store(d.id, 'r1', 1)
    const before = repo.listChecks(s.id).map((c) => [c.id, c.verdict ?? null])
    await runner.message(s.id, 'next')
    // His skipped check stays without a verdict, and no check was answered for him.
    expect(repo.listChecks(s.id).filter((c) => c.verdict).length).toBe(0)
    expect(before.length).toBe(1)
  })
})

describe('the teacher remembers earlier lessons', () => {
  it('the first turn of a new lesson carries a digest of earlier ones', async () => {
    const old = repo.createSession('Vectors in 3D', 'sonnet')
    repo.updateSession(old.id, { phase: 'done', probe: probeArgs })
    const s = repo.createSession('Distance from a point to a plane', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Hi')])
    await makeRunner(backend).start(s.id)
    expect(backend.calls[0].text).toContain('Earlier lessons')
    expect(backend.calls[0].text).toContain('Vectors in 3D')
  })

  it('a first lesson has no digest', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Hi')])
    await makeRunner(backend).start(s.id)
    expect(backend.calls[0].text).not.toContain('Earlier lessons')
  })
})

describe('demos', () => {
  const teachingSession = (): string => {
    const s = repo.createSession('Goal', 'sonnet')
    repo.updateSession(s.id, {
      phase: 'teaching',
      probe: probeArgs,
      plan: planArgs.nodes.map((n) => ({ ...n, status: n.id === 'n1' ? 'current' : 'todo' })),
      currentNodeId: 'n1'
    })
    repo.appendMessage(s.id, 'learner', 'Goal')
    repo.appendMessage(s.id, 'teacher', 'earlier')
    return s.id
  }

  it('records the demo under the teacher text and starts building it only after the turn succeeds', async () => {
    const id = teachingSession()
    const started: string[] = []
    let startedDuringTurn = -1
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Play with the rate:')
        const r = await req.onToolCall('make_demo', {
          title: 'GD',
          brief: 'slider for the rate',
          skill: 'cobol',
          facts: ['0.1 converges']
        })
        expect(r.isError).toBeFalsy()
        startedDuringTurn = started.length
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'd' }
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      startDemo: (demoId) => started.push(demoId)
    })
    await runner.message(id, 'go on')
    const [demo] = repo.listDemos(id)
    const teacher = repo
      .listMessages(id)
      .filter((m) => m.role === 'teacher')
      .at(-1)!
    expect(demo).toMatchObject({
      title: 'GD',
      messageSeq: teacher.seq,
      status: 'pending',
      // An unknown skill is stored as the one that was really used.
      skill: 'how-things-work',
      facts: ['0.1 converges']
    })
    expect(startedDuringTurn).toBe(0)
    expect(started).toEqual([demo.id])
  })

  it('a failed turn removes its demo and never builds it', async () => {
    const id = teachingSession()
    const started: string[] = []
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Play:')
        await req.onToolCall('make_demo', { title: 'GD', brief: 'b', facts: ['f'] })
        throw new BackendError('network', 'offline')
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'SYSTEM',
      startDemo: (d) => started.push(d)
    })
    await runner.message(id, 'go on')
    expect(repo.listDemos(id)).toEqual([])
    expect(started).toEqual([])
  })
})

describe('visuals made with the plan', () => {
  const visual = (title: string): object => ({
    title,
    brief: `see ${title}`,
    skill: 'programming',
    facts: ['f']
  })
  const node = (id: string, title?: string): object => ({
    id,
    title: `Step ${id}`,
    dependsOn: [],
    ...(title ? { visual: visual(title) } : {})
  })
  let id: string
  let queued: string[][]
  let started: string[]
  beforeEach(() => {
    const s = repo.createSession('Goal', 'sonnet')
    id = s.id
    repo.updateSession(id, { phase: 'planning', probe: probeArgs })
    repo.appendMessage(id, 'learner', 'Goal')
    queued = []
    started = []
  })
  /** Runs one turn whose tool calls are these, and gives back the replies. */
  const turn = async (
    calls: Array<[string, object]>,
    then: 'ends' | 'fails' = 'ends'
  ): Promise<string[]> => {
    const replies: string[] = []
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Text.')
        for (const [name, args] of calls) replies.push((await req.onToolCall(name, args)).text)
        // Nothing is built, and nothing thrown away, before the turn is saved.
        expect(queued).toEqual([])
        expect(started).toEqual([])
        if (then === 'fails') throw new BackendError('network', 'offline')
        return { sessionId: 'x' }
      }
    ])
    queued = []
    started = []
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      startDemo: (d) => started.push(d),
      queueDemos: (ids) => queued.push(ids)
    })
    await runner.message(id, 'go on')
    return replies
  }
  const titles = (): string[] => repo.listDemos(id).map((d) => d.title)
  const demo = (title: string): string => repo.listDemos(id).find((d) => d.title === title)!.id

  it('are stored in plan order, unshown, and queued once the turn is saved', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A'), node('n2'), node('n3', 'B')] }]])
    expect(repo.listDemos(id)).toMatchObject([
      { title: 'A', nodeId: 'n1', shownSeq: null, skill: 'programming', status: 'pending' },
      { title: 'B', nodeId: 'n3', shownSeq: null }
    ])
    expect(queued).toEqual([[demo('A'), demo('B')]])
    expect(started).toEqual([])
    // The plan itself stays as it was: a visual is not part of a step he can see.
    expect(Object.keys(repo.getSession(id)!.plan![0])).not.toContain('visual')
  })

  it('a new plan keeps, replaces and drops them step by step', async () => {
    await turn([
      [
        'set_plan',
        { nodes: [node('n1', 'Kept'), node('n2', 'Old'), node('n3', 'Gone'), node('n4', 'Same')] }
      ]
    ])
    const same = demo('Same')
    await turn([['set_plan', { nodes: [node('n4', 'Same'), node('n1'), node('n2', 'New')] }]])
    expect(titles().sort()).toEqual(['Kept', 'New', 'Same'])
    // Asked for again word for word: the one already made will do.
    expect(demo('Same')).toBe(same)
    expect(queued).toEqual([[same, demo('Kept'), demo('New')]])
  })

  it('a plan sent again does not build a visual he has already seen', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A'), node('n2')] }]])
    repo.updateDemo(demo('A'), { status: 'done', html: 'x' })
    await turn([
      ['set_current_node', { id: 'n1' }],
      ['show_visual', { id: 'n1' }]
    ])
    await turn([['set_plan', { nodes: [node('n1', 'A'), node('n2')] }]])
    expect(titles()).toEqual(['A'])
    expect(queued).toEqual([])
  })

  it('a failed turn leaves the visuals exactly as they were', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A'), node('n2', 'B')] }]])
    const before = repo.listDemos(id)
    await turn([['set_plan', { nodes: [node('n2', 'C')] }]], 'fails')
    expect(repo.listDemos(id)).toEqual(before)
    await turn(
      [
        ['set_current_node', { id: 'n1' }],
        ['show_visual', { id: 'n1' }]
      ],
      'fails'
    )
    expect(repo.listDemos(id)).toEqual(before)
  })

  it('moving to a step reminds the teacher of its visual, and showing it puts it under the text', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A'), node('n2')] }]])
    repo.updateDemo(demo('A'), { status: 'done', html: 'x' })
    const [moved, shown, again] = await turn([
      ['set_current_node', { id: 'n1' }],
      ['show_visual', { id: 'n1' }],
      ['show_visual', { id: 'n1' }]
    ])
    expect(moved).toContain('"A"')
    expect(moved).toContain('show_visual')
    expect(shown).toContain('is under your text')
    expect(again).toMatch(/already|one visual/i)
    const teacher = repo.listMessages(id).filter((m) => m.role === 'teacher')
    expect(repo.getDemo(demo('A'))!.shownSeq).toBe(teacher.at(-1)!.seq)
    expect(updates.filter((u) => u.kind === 'demo').at(-1)!.data).toMatchObject({ title: 'A' })
    // A shown one stays for good, whatever happens to its step.
    await turn([['set_plan', { nodes: [node('n2')] }]])
    expect(titles()).toEqual(['A'])
    const [plain] = await turn([['set_current_node', { id: 'n2' }]])
    expect(plain).not.toContain('show_visual')
  })

  it('one still waiting to be built is shown as being built, and jumps the queue', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A'), node('n2', 'B')] }]])
    const [, shown] = await turn([
      ['set_current_node', { id: 'n2' }],
      ['show_visual', { id: 'n2' }]
    ])
    expect(shown).toContain('still being built')
    expect(started).toEqual([demo('B')])
    expect(queued).toEqual([[demo('A')]])
  })

  it('one that could not be made gets no card, and leaves room for another', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A')] }]])
    repo.updateDemo(demo('A'), { status: 'error', error: 'no' })
    const [moved, shown, other] = await turn([
      ['set_current_node', { id: 'n1' }],
      ['show_visual', { id: 'n1' }],
      ['make_demo', { title: 'Z', brief: 'b', facts: ['f'] }]
    ])
    expect(moved).not.toContain('show_visual')
    expect(shown).toMatch(/without it/)
    expect(other).toContain('built in the background')
    expect(repo.getDemo(demo('A'))!.shownSeq).toBeNull()
  })

  it('each turn on a step says its visual is still waiting', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A')] }]])
    await turn([['set_current_node', { id: 'n1' }]])
    const backend = new FakeBackend([textThenCheck('More.')])
    await makeRunner(backend).message(id, 'and?')
    expect(backend.calls[0].text).toContain('show_visual')
    expect(backend.calls[0].text).toContain('"A"')
  })

  it('the end of the lesson clears the ones never shown, so nothing more is built', async () => {
    await turn([['set_plan', { nodes: [node('n1', 'A'), node('n2', 'B')] }]])
    await turn([
      ['set_current_node', { id: 'n1' }],
      ['show_visual', { id: 'n1' }]
    ])
    // n2 is passed through without its visual, then the lesson ends.
    await turn([
      ['set_current_node', { id: 'n2' }],
      ['lesson_done', { summary: 'You can now draw a shape with circles.' }]
    ])
    expect(titles()).toEqual(['A'])
    expect(queued).toEqual([])
  })
})

function fakeLibrary(): NonNullable<TurnRunnerDeps['library']> {
  return {
    search: async () => ({
      hits: [
        {
          fileId: 4,
          name: 'Networks.pdf',
          path: '/x/Networks.pdf',
          page: 7,
          snippet: '«handshake»'
        }
      ],
      unindexed: []
    }),
    read: async (fileId, pages) => ({
      name: 'Networks.pdf',
      pages: pages.map((page) => ({ page, text: `page ${page} of ${fileId}` }))
    }),
    contents: (fileId) =>
      fileId === 4
        ? {
            name: 'Networks.pdf',
            outline: [{ title: 'TCP', page: 7, depth: 0 }],
            source: 'bookmarks'
          }
        : null,
    view: async (fileId, page) =>
      fileId === 4 && page <= 10
        ? { name: 'Networks.pdf', image: { mediaType: 'image/jpeg', base64: 'AAAA' } }
        : null
  }
}

describe('library tools', () => {
  it('shows Claude a page as a picture (at most two a turn) and gives chapter maps', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const results: Array<{ text: string; image?: unknown }> = []
    const backend = new FakeBackend([
      async (req) => {
        results.push(await req.onToolCall('book_contents', { file: 4 }))
        results.push(await req.onToolCall('view_page', { file: 4, page: 7 }))
        results.push(await req.onToolCall('view_page', { file: 4, page: 99 }))
        results.push(await req.onToolCall('view_page', { file: 4, page: 8 }))
        results.push(await req.onToolCall('view_page', { file: 4, page: 9 }))
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'l' }
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'SYSTEM',
      library: fakeLibrary()
    })
    await runner.start(s.id)
    expect(results[0].text).toContain('- TCP: p. 7')
    expect(results[1].image).toEqual({ mediaType: 'image/jpeg', base64: 'AAAA' })
    expect(results[1].text).toContain('Networks.pdf, page 7')
    expect(results[2].image).toBeUndefined()
    expect(results[2].text).toMatch(/no page 99/i)
    expect(results[3].image).toBeDefined()
    expect(results[4].image).toBeUndefined()
    expect(results[4].text).toMatch(/two pages/i)
  })

  it('a code file has no page picture: Claude is told to read it instead', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const results: Array<{ text: string; image?: unknown }> = []
    const lib = fakeLibrary()
    lib.contents = (fileId) =>
      fileId === 5 ? { name: 'loops.py', outline: [], source: 'bookmarks' } : null
    const backend = new FakeBackend([
      async (req) => {
        results.push(await req.onToolCall('view_page', { file: 5, page: 1 }))
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'l' }
      }
    ])
    await new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      library: lib
    }).start(s.id)
    expect(results[0].image).toBeUndefined()
    expect(results[0].text).toMatch(/loops\.py is a code or text file.*read_pages/)
  })

  it('searches and reads his library inside the turn, and stops after six lookups', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const results: string[] = []
    const backend = new FakeBackend([
      async (req) => {
        results.push((await req.onToolCall('search_library', { query: 'handshake' })).text)
        results.push((await req.onToolCall('read_pages', { file: 4, pages: '7' })).text)
        for (let i = 0; i < 5; i++)
          results.push((await req.onToolCall('search_library', { query: 'more' })).text)
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'l' }
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'SYSTEM',
      library: fakeLibrary()
    })
    await runner.start(s.id)
    expect(results[0]).toContain('Networks.pdf')
    expect(results[1]).toContain('page 7 of 4')
    expect(results.at(-1)).toMatch(/enough/i)
    expect(repo.pendingCheck(s.id)).not.toBeNull()
  })

  it('without a library, tells Claude there is nothing to search', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    let text = ''
    const backend = new FakeBackend([
      async (req) => {
        text = (await req.onToolCall('search_library', { query: 'x' })).text
        return { sessionId: 'l' }
      }
    ])
    await makeRunner(backend).start(s.id)
    expect(text).toMatch(/no library/i)
  })
})

describe('lesson sources and page cards', () => {
  /** His library: a worksheet attached to the lesson (file 1) and a textbook that isn't (file 2). */
  function attach(sessionId: string): { sheet: number; book: number } {
    const lib = new LibraryRepo(db)
    const sheet = lib.upsertFile('', { path: '/Desktop/Worksheet 3.pdf', size: 1, mtimeMs: 1 })
    lib.setFileIndexed(sheet, 2)
    const book = lib.upsertFile('/lib', { path: '/lib/Textbook.pdf', size: 1, mtimeMs: 1 })
    lib.setFileIndexed(book, 500)
    repo.addSource(sessionId, sheet)
    return { sheet, book }
  }

  it('tells the teacher about the attached files and searches them first', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const { sheet, book } = attach(s.id)
    const searches: Array<number[] | undefined> = []
    let result = ''
    const backend = new FakeBackend([
      async (req) => {
        result = (await req.onToolCall('search_library', { query: 'entropy' })).text
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'l' }
      }
    ])
    const library = fakeLibrary()
    library.search = async (_q, _limit, fileIds) => {
      searches.push(fileIds)
      const hit = (fileId: number, name: string): Hit => ({
        fileId,
        name,
        path: `/x/${name}`,
        page: 2,
        snippet: '«entropy»'
      })
      return {
        hits: fileIds
          ? [hit(sheet, 'Worksheet 3.pdf')]
          : [hit(sheet, 'Worksheet 3.pdf'), hit(book, 'Textbook.pdf')],
        unindexed: []
      }
    }
    const runner = new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      library
    })
    await runner.start(s.id)
    expect(backend.calls[0].text).toContain(`file ${sheet}, Worksheet 3.pdf`)
    // Few hits in the lesson's own files, so the rest of the library is searched too.
    expect(searches).toEqual([[sheet], undefined])
    expect(result).toMatch(
      /this lesson's files[\s\S]*Worksheet 3\.pdf[\s\S]*elsewhere in his library[\s\S]*Textbook\.pdf/i
    )
    expect(result.match(/Worksheet 3\.pdf/g)).toHaveLength(1)
  })

  it('records the pages the teacher read or looked at, under its message, for page cards', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const { sheet } = attach(s.id)
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Look at your worksheet.')
        await req.onToolCall('read_pages', { file: sheet, pages: '1-2' })
        await req.onToolCall('view_page', { file: 4, page: 3 })
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'l' }
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'S',
      library: fakeLibrary()
    })
    await runner.start(s.id)
    const refs = repo.listPageRefs(s.id)
    expect(refs.map((r) => [r.fileId, r.page, r.kind])).toEqual([
      [sheet, 1, 'read'],
      [sheet, 2, 'read'],
      [4, 3, 'view']
    ])
    const teacher = repo.listMessages(s.id).find((m) => m.role === 'teacher')
    expect(refs.every((r) => r.messageSeq === teacher?.seq)).toBe(true)
    expect(updates.filter((u) => u.kind === 'page')).toHaveLength(3)
  })

  it('removes page cards with the turn when a turn is undone', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const { sheet } = attach(s.id)
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('read_pages', { file: sheet, pages: '1' })
        throw new Error('network down')
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      library: fakeLibrary()
    })
    await runner.start(s.id).catch(() => undefined)
    expect(repo.listPageRefs(s.id)).toEqual([])
  })
})

describe('gradeLocally', () => {
  const math = (over: Partial<Check> = {}): Check => ({
    id: 'c',
    sessionId: 's',
    messageSeq: 1,
    kind: 'math',
    prompt: 'Expand 2(x+1).',
    expectedLatex: '2(x+1)',
    createdAt: '',
    ...over
  })

  it('marks a typed maths answer on the spot, in any equivalent form', () => {
    expect(gradeLocally(math(), { latex: '2+2x' })).toBe('correct')
    expect(gradeLocally(math(), { latex: '2x+1' })).toBe('incorrect')
    expect(gradeLocally(math({ expectedLatex: '\\pi', sigFigs: 3 }), { latex: '3.14' })).toBe(
      'correct'
    )
  })

  it("leaves it to Claude when there is no single expected answer or it can't decide", () => {
    expect(gradeLocally(math({ expectedLatex: undefined }), { latex: '2x+2' })).toBe('judge')
    expect(gradeLocally(math({ expectedLatex: '2' }), { latex: '\\int x' })).toBe('judge')
    expect(gradeLocally(math(), { latex: '2x+2', photoPaths: ['/p.jpg'] })).toBe('judge')
  })
})

describe('knowledge graph', () => {
  const graphDep = (
    items: Array<{ id: number; text: string; from: string[] }>
  ): NonNullable<TurnRunnerDeps['graph']> => ({
    search: (q, limit) =>
      items
        .filter((i) =>
          q
            .toLowerCase()
            .split(/\W+/)
            .some((w) => w && i.text.toLowerCase().includes(w))
        )
        .slice(0, limit)
  })
  const ideas = [
    { id: 1, text: 'The normal of ax+by+cz=d is (a,b,c)', from: ['Planes'] },
    {
      id: 2,
      text: 'Projection of v onto n is (v·n)/|n|',
      from: ['Distance from a point to a plane']
    }
  ]

  it('the first turn lists ideas he has met that match the goal', async () => {
    const s = repo.createSession('Distance from a point to a plane', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Hi')])
    await new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      graph: graphDep(ideas)
    }).start(s.id)
    expect(backend.calls[0].text).toContain('Ideas he has met before that may matter here:')
    expect(backend.calls[0].text).toContain('The normal of ax+by+cz=d is (a,b,c)')
  })

  it('the first turn has no graph block when nothing matches', async () => {
    const s = repo.createSession('Photosynthesis', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Hi')])
    await new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      graph: graphDep(ideas)
    }).start(s.id)
    expect(backend.calls[0].text).not.toContain('Ideas he has met before')
  })

  it('search_graph answers with ideas and where they came from', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    let result = ''
    const backend = new FakeBackend([
      async (req) => {
        result = (await req.onToolCall('search_graph', { query: 'projection' })).text
        return textThenCheck('Hi')(req)
      }
    ])
    await new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      graph: graphDep(ideas)
    }).start(s.id)
    expect(result).toContain('Projection of v onto n is (v·n)/|n|')
    expect(result).toContain('from: Distance from a point to a plane')
  })

  it('search_graph counts toward the six library calls per turn', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const results: string[] = []
    const backend = new FakeBackend([
      async (req) => {
        for (let i = 0; i < 7; i++)
          results.push((await req.onToolCall('search_graph', { query: 'normal' })).text)
        return textThenCheck('Hi')(req)
      }
    ])
    await new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      graph: graphDep(ideas)
    }).start(s.id)
    expect(results[5]).toContain('The normal of')
    expect(results[6]).toMatch(/enough/i)
  })

  it('find_questions answers from his files and counts toward the library calls', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const results: string[] = []
    const asked: unknown[] = []
    const backend = new FakeBackend([
      async (req) => {
        for (let i = 0; i < 4; i++)
          results.push((await req.onToolCall('search_graph', { query: 'normal' })).text)
        for (let i = 0; i < 3; i++)
          results.push(
            (await req.onToolCall('find_questions', { topics: ['K1.2'], marks: [2, 6] })).text
          )
        return textThenCheck('Hi')(req)
      }
    ])
    await new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      graph: graphDep(ideas),
      questions: {
        find: (sessionId, args) => {
          asked.push([sessionId, args])
          return '12: K1.2, 4 marks, Nov 2019. A made-up question.'
        }
      }
    }).start(s.id)
    expect(asked[0]).toEqual([s.id, { topics: ['K1.2'], marks: [2, 6] }])
    expect(results[4]).toContain('12: K1.2, 4 marks')
    expect(results[5]).toContain('12: K1.2')
    expect(results[6]).toMatch(/enough/i)
  })

  it('find_questions in a lesson without a subject says so', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    let result = ''
    const backend = new FakeBackend([
      async (req) => {
        result = (await req.onToolCall('find_questions', {})).text
        return textThenCheck('Hi')(req)
      }
    ])
    await new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      questions: { find: () => null }
    }).start(s.id)
    expect(result).toMatch(/no subject yet/)
  })
})

describe('topic tags', () => {
  it('the first lesson turn lists topics, set_plan stores suggestions, and starting to teach confirms them', async () => {
    const subjects = new SubjectsRepo(db)
    subjects.seed(CATALOG)
    const s = repo.createSession('Where a line meets a plane', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('probe_done', probeArgs)
        const bad = await req.onToolCall('set_plan', { ...planArgs, topics: ['nope'] })
        expect(bad.isError).toBe(true)
        await req.onToolCall('set_plan', { ...planArgs, topics: ['g_plane', 'g_line'] })
        req.onText('Here is the route.')
        return { sessionId: 'x' }
      },
      textThenCheck('Normals first.')
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      subjects
    })
    await runner.start(s.id)
    expect(backend.calls[0].text).toContain('g_plane: Planes & intersections (Math AA)')
    expect(subjects.tags(s.id).map((t) => [t.topicId, t.confirmed])).toEqual([
      ['g_line', false],
      ['g_plane', false]
    ])
    await runner.message(s.id, 'Start the lesson.')
    expect(subjects.tags(s.id).every((t) => t.confirmed)).toBe(true)
  })
})

describe('topic tags after a restart', () => {
  it('a lesson restarted before its plan gets the topic list again', async () => {
    const subjects = new SubjectsRepo(db)
    subjects.seed(CATALOG)
    const s = repo.createSession('Where a line meets a plane', 'sonnet')
    const backend = new FakeBackend([textThenCheck('First question')])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      subjects
    })
    await runner.start(s.id)
    backend.push(
      async () => {
        throw new BackendError('resume-failed', 'No conversation found')
      },
      textThenCheck('Back on track', 'sdk2')
    )
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0, confidence: 70 })
    expect(backend.calls[2].resumeId).toBeNull()
    expect(backend.calls[2].text).toContain('g_plane: Planes & intersections (Math AA)')
  })
})

describe('recurring mistakes', () => {
  it('the first lesson turn includes recurring mistakes', async () => {
    const s = repo.createSession('Planes', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Hi.')])
    await new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      mistakes: () => 'Mistakes he keeps making in exams:\n- Early rounding: 3 times'
    }).start(s.id)
    expect(backend.calls[0].text).toContain('- Early rounding: 3 times')
  })
})

describe('context fill', () => {
  it('saves how full Claude’s context was after the turn', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const step: Step = async (req) => {
      req.onText('Hi')
      await req.onToolCall('ask_check', choiceCheck)
      return { sessionId: 'sdk1', contextTokens: 61_000, contextWindow: 200_000 }
    }
    await makeRunner(new FakeBackend([step])).start(s.id)
    expect(repo.getSession(s.id)).toMatchObject({ contextTokens: 61_000, contextWindow: 200_000 })
  })

  it('forgets the last model’s window when a turn reports none', async () => {
    // Claude, then a service that says nothing of its window: Claude's size no longer applies.
    const s = repo.createSession('Goal', 'sonnet')
    const claude: Step = async (req) => {
      req.onText('Hi')
      await req.onToolCall('ask_check', choiceCheck)
      return { sessionId: 'sdk1', contextTokens: 61_000, contextWindow: 200_000 }
    }
    const other: Step = async (req) => {
      req.onText('Next')
      await req.onToolCall('ask_check', choiceCheck)
      return { sessionId: 'conv1', contextTokens: 9_000 }
    }
    const runner = makeRunner(new FakeBackend([claude, other]))
    await runner.start(s.id)
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    expect(repo.getSession(s.id)).toMatchObject({ contextTokens: 9_000, contextWindow: null })
  })
})

describe('automatic compaction (study tools design §4)', () => {
  /** A first turn whose reply leaves the context this full. */
  const fullTurn =
    (tokens: number): Step =>
    async (req) => {
      req.onText('First question')
      await req.onToolCall('ask_check', choiceCheck)
      return { sessionId: 'old', contextTokens: tokens, contextWindow: 200_000 }
    }

  it('before the next turn, writes notes, drops the old conversation and continues from them', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([fullTurn(175_000), textThenCheck('Next', 'new')])
    const compact = vi.fn(async () => 'He knows normals; unsure about projection.')
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'S',
      compact
    })
    await runner.start(s.id)
    const check = repo.pendingCheck(s.id)!
    await runner.answer(s.id, check.id, { choiceIndex: 0 })
    expect(compact).toHaveBeenCalledWith(s.id, expect.anything(), expect.any(Function))
    expect(backend.calls[1].resumeId).toBeNull()
    expect(backend.calls[1].text).toContain('He knows normals; unsure about projection.')
    // The last few messages stay word for word after the notes (only two here).
    expect(backend.calls[1].text).toContain('Teacher: First question')
    expect(repo.getSession(s.id)!.notesSeq).toBe(0)
    const got = repo.getSession(s.id)!
    expect(got.notes).toBe('He knows normals; unsure about projection.')
    expect(got.sdkSessionId).toBe('new')
    expect(
      repo.listMessages(s.id).some((m) => m.role === 'note' && /compacted/i.test(m.markdown))
    ).toBe(true)
  })

  it('leaves a lesson below the line alone, and keeps going in the old conversation if notes fail', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([fullTurn(20_000), textThenCheck('Q2', 'old')])
    const compact = vi.fn(async () => 'notes')
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'S',
      compact
    })
    await runner.start(s.id)
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    expect(compact).not.toHaveBeenCalled()
    expect(backend.calls[1].resumeId).toBe('old')

    const t = repo.createSession('Goal 2', 'sonnet')
    const backend2 = new FakeBackend([fullTurn(180_000), textThenCheck('Q2', 'old')])
    const failing = vi.fn(async () => {
      throw new Error('Haiku was busy')
    })
    const runner2 = new TurnRunner({
      repo,
      backend: backend2,
      emit: () => undefined,
      systemPrompt: 'S',
      compact: failing
    })
    await runner2.start(t.id)
    await runner2.answer(t.id, repo.pendingCheck(t.id)!.id, { choiceIndex: 0 })
    expect(failing).toHaveBeenCalled()
    expect(backend2.calls[1].resumeId).toBe('old')
    expect(repo.getSession(t.id)!.notes).toBeNull()
    expect(repo.getTurnState(t.id).status).toBe('idle')
  })
})

describe('a compaction that goes silent (2026-12-19)', () => {
  it('is stopped by the stall watch, and the turn fails with Retry instead of hanging', async () => {
    vi.useFakeTimers()
    try {
      const fullTurn =
        (tokens: number): Step =>
        async (req) => {
          req.onText('First question')
          await req.onToolCall('ask_check', choiceCheck)
          return { sessionId: 'old', contextTokens: tokens, contextWindow: 200_000 }
        }
      const s = repo.createSession('Goal', 'sonnet')
      const backend = new FakeBackend([fullTurn(180_000), textThenCheck('Q2', 'old')])
      const heard: Array<() => void> = []
      const compact = vi.fn(
        (_id: string, signal: AbortSignal, onActivity?: () => void) =>
          new Promise<string>((_, reject) => {
            if (onActivity) heard.push(onActivity)
            signal.addEventListener('abort', () => reject(new Error('aborted')))
          })
      )
      const runner = new TurnRunner({
        repo,
        backend,
        emit: () => undefined,
        systemPrompt: 'S',
        compact,
        stallLimitMs: () => 60_000
      })
      await runner.start(s.id)
      const answered = runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
      await vi.advanceTimersByTimeAsync(120_000)
      await answered
      expect(compact).toHaveBeenCalled()
      expect(heard).toHaveLength(1)
      expect(backend.calls).toHaveLength(1)
      expect(repo.getTurnState(s.id)).toMatchObject({ status: 'error', errorCode: 'other' })
      expect(repo.getTurnState(s.id).error).toContain('stopped responding')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('personas reach Claude (tutor personas 2026-12-03)', () => {
  const withLib = (backend: ModelBackend, lib = personaLibrary().lib): TurnRunner =>
    new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      personas: lib
    })

  it('a lesson teaches in its persona; a lesson with none in the default', async () => {
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], { persona: 'quick' })
    const b = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q'), textThenCheck('Q')])
    const runner = withLib(backend)
    await runner.start(a.id)
    await runner.start(b.id)
    expect(backend.calls[0].systemPrompt).toBe(
      withPersona('SYSTEM', builtInPersona('guided'), 'lesson', builtInPersona('quick'))
    )
    expect(backend.calls[1].systemPrompt).toBe(
      withPersona('SYSTEM', builtInPersona('guided'), 'lesson', builtInPersona('balanced'))
    )
  })

  it('a project teaches in its role, with no lesson shape (project roles 2026-12-21)', async () => {
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], {
      isProject: true,
      persona: 'role:supervisor'
    })
    const backend = new FakeBackend([textThenCheck('Q')])
    await withLib(backend).start(a.id)
    expect(backend.calls[0].systemPrompt).toBe(
      withPersona('SYSTEM', builtInPersona('supervisor'), 'project')
    )
    expect(backend.calls[0].systemPrompt).toContain('Project role: Supervisor')
    expect(backend.calls[0].systemPrompt).not.toContain('Lesson shape')
  })

  it('a project started before roles keeps its lesson voice and shape', async () => {
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], {
      isProject: true,
      persona: 'socratic|detailed'
    })
    const backend = new FakeBackend([textThenCheck('Q')])
    await withLib(backend).start(a.id)
    expect(backend.calls[0].systemPrompt).toBe(
      withPersona('SYSTEM', builtInPersona('socratic'), 'lesson', builtInPersona('detailed'))
    )
  })

  it('a Socratic lesson from before keeps the Socratic rules', async () => {
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], { persona: 'socratic' })
    const backend = new FakeBackend([textThenCheck('Q')])
    await withLib(backend).start(a.id)
    expect(backend.calls[0].systemPrompt).toMatch(/^SYSTEM[\s\S]*Teaching persona: Socratic/)
  })

  it('a lesson whose own persona file was deleted is taught in the default and still runs', async () => {
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], {
      persona: 'file:gone.md'
    })
    const backend = new FakeBackend([textThenCheck('Q')])
    await withLib(backend).start(a.id)
    expect(backend.calls[0].systemPrompt).toBe(
      withPersona('SYSTEM', builtInPersona('guided'), 'lesson', builtInPersona('balanced'))
    )
    expect(repo.getTurnState(a.id).status).toBe('idle')
  })

  it('two turns with the same persona send the same system prompt, and a switch counts next turn', async () => {
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], { persona: 'quick' })
    const backend = new FakeBackend([textThenCheck('Q'), textThenCheck('Q'), textThenCheck('Q')])
    const runner = withLib(backend)
    await runner.start(a.id)
    const c1 = repo.pendingCheck(a.id)!
    await runner.answer(a.id, c1.id, { choiceIndex: 0, confidence: 60 })
    expect(backend.calls[1].systemPrompt).toBe(backend.calls[0].systemPrompt)
    repo.updateSession(a.id, { persona: 'exam-coach' }, { touch: false })
    const c2 = repo.pendingCheck(a.id)!
    await runner.answer(a.id, c2.id, { choiceIndex: 0, confidence: 60 })
    expect(backend.calls[2].systemPrompt).toBe(
      withPersona('SYSTEM', builtInPersona('exam-coach'), 'lesson', builtInPersona('balanced'))
    )
  })

  it('his own file persona is read fresh each turn', async () => {
    const { lib, dir } = personaLibrary({
      'mine.md': '---\nname: Mine\ndescription: d\n---\n\nFirst version.'
    })
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], {
      persona: 'file:mine.md'
    })
    const backend = new FakeBackend([textThenCheck('Q'), textThenCheck('Q')])
    const runner = withLib(backend, lib)
    await runner.start(a.id)
    writeFileSync(join(dir, 'mine.md'), '---\nname: Mine\ndescription: d\n---\n\nSecond version.')
    await runner.answer(a.id, repo.pendingCheck(a.id)!.id, { choiceIndex: 0, confidence: 60 })
    expect(backend.calls[0].systemPrompt).toContain('First version.')
    expect(backend.calls[1].systemPrompt).toContain('Second version.')
  })
})

describe('compaction backs off after a failure (review minor)', () => {
  it('does not retry failed notes every turn; it waits for the next step', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const full: Step = async (req) => {
      req.onText('Q')
      await req.onToolCall('ask_check', choiceCheck)
      return { sessionId: 'old', contextTokens: 180_000, contextWindow: 200_000 }
    }
    const backend = new FakeBackend([full, full, full])
    const failing = vi.fn(async () => {
      throw new Error('too long for Haiku')
    })
    const runner = new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      compact: failing
    })
    await runner.start(s.id)
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    expect(failing).toHaveBeenCalledTimes(1)
  })
})

describe('in Russian (Russian version 2026-12-03)', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('stores the usage-limit error in Russian when the SDK reports rate_limit', async () => {
    setMainI18n(makeI18n('ru'))
    const s = repo.createSession('Векторы', 'sonnet')
    const backend = new FakeBackend([
      async () => {
        throw new BackendError('quota', 'rate_limit')
      }
    ])
    await makeRunner(backend).start(s.id)
    const state = repo.getTurnState(s.id)
    expect(state.status).toBe('error')
    expect(state.error).toBe(
      'Лимит использования Вашего тарифа Claude пока исчерпан. Нажмите «Повторить», когда он обновится, или выберите другой ИИ в Настройках › Модель ИИ.'
    )
  })

  it('names the job in Russian, and refuses in Russian', async () => {
    setMainI18n(makeI18n('ru'))
    const s = repo.createSession('Векторы', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1')])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    expect(backend.calls[0].job.label).toBe('урок «Векторы»')
    await expect(runner.start(s.id)).rejects.toThrow('Этот урок уже начат.')
    await expect(runner.retry(s.id)).rejects.toThrow('Повторять нечего.')
  })
})

describe('one persona per turn (teaching quality 2026-12-05)', () => {
  const count = (s: string, x: string): number => s.split(x).length - 1

  it('a lesson turn names exactly one persona', async () => {
    const a = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], { persona: 'quick' })
    const b = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q'), textThenCheck('Q')])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      personas: personaLibrary().lib
    })
    await runner.start(a.id)
    await runner.start(b.id)
    for (const call of backend.calls) {
      expect(count(call.systemPrompt, 'Teaching persona:')).toBe(1)
      expect(count(call.systemPrompt, '<persona>')).toBe(1)
    }
  })
})

describe('the lesson ends only when nothing waits for him (bug 2026-12-15)', () => {
  it('keeps the lesson open when the tutor poses a check and then calls lesson_done', async () => {
    const s = repo.createSession('Made-up goal: circles drawing shapes', 'sonnet')
    repo.updateSession(s.id, {
      probe: { goal: 'g', strands: [] } as unknown as Session['probe'],
      // One step only, so nothing but the waiting check stands in the way of the end.
      plan: [{ id: 'n1', title: 'Spinners', dependsOn: [], status: 'current' }],
      currentNodeId: 'n1',
      phase: 'teaching'
    })
    const ended: string[] = []
    let doneReply: { text: string; isError?: boolean } = { text: '' }
    const backend = new FakeBackend([
      textThenCheck('First check.'),
      async (req) => {
        req.onText('Nearly: now put t = 0 into your derivative.')
        expect((await req.onToolCall('ask_check', choiceCheck)).isError).toBeFalsy()
        doneReply = await req.onToolCall('lesson_done', { summary: 'x' })
        return { sessionId: 'sdk1' }
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      onLessonDone: (id) => ended.push(id)
    })
    await runner.message(s.id, 'go on')
    const first = repo.pendingCheck(s.id)!
    await runner.answer(s.id, first.id, { choiceIndex: 1 })

    expect(doneReply.isError).toBe(true)
    const after = repo.getSession(s.id)!
    expect(after.phase).toBe('teaching')
    expect(after.plan!.map((n) => n.status)).toEqual(['current'])
    // His reply and the new question are there to read and answer; no closing card.
    const pending = repo.pendingCheck(s.id)!
    expect(pending.id).not.toBe(first.id)
    expect(repo.getTurnState(s.id)!.pendingCheckId).toBe(pending.id)
    const msgs = repo.listMessages(s.id)
    expect(msgs.some((m) => m.role === 'note')).toBe(false)
    expect(msgs.at(-1)!.markdown).toBe(
      'Nearly: now put t = 0 into your derivative.\n\nTry this one.'
    )
    expect(ended).toEqual([])
  })
})

describe('a finished lesson can go on (fix round 2026-12-13)', () => {
  it('keeps the suggested ways on, then extends the same plan and finishes again', async () => {
    const s = repo.createSession('RSA', 'sonnet')
    repo.updateSession(s.id, {
      probe: { goal: 'g', strands: [] } as unknown as Session['probe'],
      plan: [{ id: 'n1', title: 'Why it works', dependsOn: [], status: 'current' }],
      currentNodeId: 'n1',
      phase: 'teaching'
    })
    const ended: string[] = []
    const call =
      (calls: Array<[string, object]>): Step =>
      async (req) => {
        req.onText('Text.')
        for (const [name, args] of calls)
          expect((await req.onToolCall(name, args)).isError, name).toBeFalsy()
        return { sessionId: 'x' }
      }
    const node = (id: string, dependsOn: string[] = []): object => ({ id, title: id, dependsOn })
    const backend = new FakeBackend([
      call([
        [
          'lesson_done',
          { summary: 'Why RSA works now makes sense.', next: ['Key sizes', 'Padding'] }
        ]
      ])
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      onLessonDone: (id) => ended.push(id)
    })
    await runner.message(s.id, 'got it')
    expect(repo.getSession(s.id)!.phase).toBe('done')
    expect(repo.nextDirections(s.id)).toEqual(['Key sizes', 'Padding'])

    backend.push(
      call([
        ['set_plan', { nodes: [node('n1'), node('n2', ['n1'])] }],
        ['set_current_node', { id: 'n2' }],
        ['ask_check', choiceCheck]
      ])
    )
    await runner.extend(s.id, 'Key sizes')
    expect(backend.calls[1].text).toContain('"Key sizes"')
    const after = repo.getSession(s.id)!
    expect(after.phase).toBe('teaching')
    expect(after.plan!.map((n) => [n.id, n.status])).toEqual([
      ['n1', 'done'],
      ['n2', 'current']
    ])
    expect(repo.nextDirections(s.id)).toEqual([])
    await expect(runner.extend(s.id, 'Again')).rejects.toThrow()

    const check = repo.pendingCheck(s.id)!
    backend.push(call([['lesson_done', { summary: 'Both steps of RSA now make sense.' }]]))
    await runner.answer(s.id, check.id, { choiceIndex: 0, confidence: 80 })
    expect(repo.getSession(s.id)!.phase).toBe('done')
    expect(ended).toEqual([s.id, s.id])
  })
})

describe('the mistake log (2026-12-14)', () => {
  it('saves a slip the tutor notes, with the reply so far, and the turn goes on', async () => {
    const s = repo.createSession('Made-up goal', 'sonnet')
    const noted: unknown[] = []
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Sorry, I misread that: you wrote 3, not 8.')
        const r = await req.onToolCall('note_slip', {
          kind: 'misread',
          what: 'Read his 3 as an 8.',
          fix: 'Reread the answer.'
        })
        expect(r.isError).toBeFalsy()
        const bad = await req.onToolCall('note_slip', { kind: 'oops', what: 'x' })
        expect(bad.isError).toBe(true)
        const c = await req.onToolCall('ask_check', choiceCheck)
        expect(c.isError).toBeFalsy()
        return { sessionId: 'sdk1' }
      }
    ])
    await new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      noteSlip: (slip) => noted.push(slip)
    }).start(s.id)
    expect(noted).toEqual([
      expect.objectContaining({
        source: 'tutor',
        kind: 'misread',
        what: 'Read his 3 as an 8.',
        fix: 'Reread the answer.',
        sessionId: s.id,
        model: 'sonnet',
        replyExcerpt: 'Sorry, I misread that: you wrote 3, not 8.'
      })
    ])
    expect(repo.pendingCheck(s.id)).not.toBeNull()
  })

  it('a slip that cannot be saved never stops the lesson', async () => {
    const s = repo.createSession('Made-up goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        const r = await req.onToolCall('note_slip', { kind: 'wrong', what: 'x' })
        expect(r.isError).toBeFalsy()
        return { sessionId: 'sdk1' }
      }
    ])
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      noteSlip: () => {
        throw new Error('disk full')
      }
    }).start(s.id)
    spy.mockRestore()
    expect(repo.getTurnState(s.id).status).toBe('idle')
  })
})

describe('sittings: the pause before the plan, the style tip and the look back', () => {
  const pausing = (backend: ModelBackend, now?: () => number): TurnRunner =>
    new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      personas: personaLibrary().lib,
      pauseForSitting: true,
      now
    })

  /** The probe turn: it may not plan, and ends with the lesson waiting for his go. */
  const probeOnly: Step = async (req) => {
    const done = await req.onToolCall('probe_done', { ...probeArgs, minutes: 40 })
    expect(done.text).toMatch(/end your turn without planning/)
    const early = await req.onToolCall('set_plan', planArgs)
    expect(early.isError).toBe(true)
    expect(early.text).toMatch(/choosing the time for this sitting/)
    req.onText('You hold the basics.')
    return { sessionId: 'x' }
  }

  it('the tutor waits after the probe, and his go (even after a restart) makes the plan', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const probing = new FakeBackend([probeOnly])
    await pausing(probing).start(s.id)
    // With study time on, the probe is asked for its guess at the lesson's length.
    expect(probing.calls[0].text).toContain('Lesson length: when you call probe_done')
    let got = repo.getSession(s.id)!
    expect(got.phase).toBe('planning')
    expect(got.plan).toBeNull()
    expect(got.probe?.minutes).toBe(40)
    expect(repo.getTurnState(s.id).status).toBe('idle')

    // A new runner over the same database: the pause survives a restart.
    const backend = new FakeBackend([
      async (req) => {
        expect((await req.onToolCall('set_plan', planArgs)).isError).toBeFalsy()
        // Not started in his own words: no style suggestion here.
        const tip = await req.onToolCall('suggest_style', { voice: 'exam-coach', reason: 'r' })
        expect(tip.isError).toBe(true)
        req.onText('Here is the route.')
        return { sessionId: 'x' }
      }
    ])
    const runner = pausing(backend)
    await runner.plan(s.id)
    expect(backend.calls[0].text).toContain('pressed go. Plan the lesson now')
    expect(backend.calls[0].text).not.toContain('suggest_style')
    got = repo.getSession(s.id)!
    expect(got.plan?.length).toBe(2)
    expect(got.styleTip).toBeNull()
    await expect(runner.plan(s.id)).rejects.toThrow(/no plan waiting/i)
  })

  it('a lesson from his own words may get a better voice; Retry keeps the go', async () => {
    const s = repo.createSession('Paper 1 on Friday', 'sonnet', 'high', 'lesson', [], {
      ownStart: true
    })
    const backend = new FakeBackend([
      probeOnly,
      async () => {
        throw new BackendError('network', 'offline')
      },
      async (req) => {
        expect(
          (await req.onToolCall('suggest_style', { voice: 'guided', reason: 'same' })).isError
        ).toBe(true)
        await req.onToolCall('set_plan', planArgs)
        const tip = await req.onToolCall('suggest_style', {
          voice: 'exam-coach',
          reason: 'Your exam is on Friday.'
        })
        expect(tip.isError).toBeFalsy()
        return { sessionId: 'x' }
      }
    ])
    const runner = pausing(backend)
    await runner.start(s.id)
    await runner.plan(s.id)
    // The failed turn left no plan and no suggestion behind.
    expect(repo.getSession(s.id)!.plan).toBeNull()
    expect(repo.getSession(s.id)!.styleTip ?? null).toBeNull()
    await runner.retry(s.id)
    expect(backend.calls[2].text).toContain('He is taught in "guided" now')
    expect(backend.calls[2].text).toContain('- exam-coach:')
    expect(repo.getSession(s.id)!.styleTip).toEqual({
      voice: 'exam-coach',
      reason: 'Your exam is on Friday.'
    })
  })

  it('with study time off the probe turn plans at once, with no sitting line and no minutes', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        const done = await req.onToolCall('probe_done', { ...probeArgs, minutes: 40 })
        expect(done.text).toMatch(/Now plan the lesson/)
        expect((await req.onToolCall('set_plan', planArgs)).isError).toBeFalsy()
        return { sessionId: 'x' }
      }
    ])
    await new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      // As in the app: the clock tells nothing and nothing pauses while study time is off.
      sitting: () => null,
      pauseForSitting: () => false
    }).start(s.id)
    expect(backend.calls[0].text).not.toContain('Sitting:')
    // Nor is the tutor asked for a guess nothing would show.
    expect(backend.calls[0].text).not.toContain('Lesson length:')
    const got = repo.getSession(s.id)!
    expect(got.plan?.length).toBe(2)
    expect(got.probe?.minutes).toBeUndefined()
  })

  it('a lesson paused before study time was switched off still gets its plan', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    let on = true
    const backend = new FakeBackend([probeOnly])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      pauseForSitting: () => on
    })
    await runner.start(s.id)
    expect(repo.getSession(s.id)!.plan).toBeNull()
    on = false
    backend.push(async (req) => {
      expect((await req.onToolCall('set_plan', planArgs)).isError).toBeFalsy()
      return { sessionId: 'x' }
    })
    await runner.plan(s.id)
    expect(repo.getSession(s.id)!.plan?.length).toBe(2)
  })

  it('opens with a look back after more than a day away, not the same day', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const now = Date.now()
    const backend = new FakeBackend([probeAndPlan, textThenCheck('Normals first.')])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      now: () => now
    })
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')
    expect(backend.calls[1].text).not.toContain('Back after')

    backend.push(textThenCheck('Where were we.'), textThenCheck('On we go.'))
    // Everything so far happened three days and an hour before the (fake) clock's now.
    const then = new Date(now - (3 * 24 + 1) * 60 * 60 * 1000).toISOString()
    db.prepare('UPDATE messages SET created_at = ?').run(then)
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0, confidence: 70 })
    expect(backend.calls[2].text).toContain('Back after 3 days away')
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0, confidence: 70 })
    expect(backend.calls[3].text).not.toContain('Back after')
  })
})

describe('a posed check ends the turn (token fix round 2, 2026-12-15)', () => {
  it('ends the run at a posed check or question, never at a refused one', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const got: Record<string, { text: string; endTurn?: boolean; isError?: boolean }> = {}
    const backend = new FakeBackend([
      async (req) => {
        got.probe = await req.onToolCall('probe_done', probeArgs)
        got.plan = await req.onToolCall('set_plan', planArgs)
        got.question = await req.onToolCall('ask_question', {
          words: 'Here is the next one.',
          question: 'Ready?'
        })
        // Refused while the question waits: a refusal never ends the turn.
        got.again = await req.onToolCall('ask_question', {
          words: 'Here is the next one.',
          question: 'Again?'
        })
        return { sessionId: 'x' }
      },
      async (req) => {
        req.onText('Normals first.')
        got.step = await req.onToolCall('set_current_node', { id: 'n1' })
        got.check = await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'x' }
      }
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')
    expect(got.probe.endTurn).toBeFalsy()
    expect(got.plan.endTurn).toBeFalsy()
    expect(got.question.endTurn).toBe(true)
    expect(got.question.text).toMatch(/^Question shown with your words/)
    expect(got.again.isError).toBe(true)
    expect(got.again.endTurn).toBeFalsy()
    expect(got.step.endTurn).toBeFalsy()
    expect(got.check.endTurn).toBe(true)
    expect(got.check.text).toMatch(/^Check shown with your words/)
  })
})

describe('the words travel inside the check (token fix round 2, 2026-12-15)', () => {
  it('makes them the tutor message, shown as they stream in and saved like any text', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        req.onWords?.('Right: the slope')
        req.onWords?.('Right: the slope is 4.')
        await req.onToolCall('ask_check', {
          ...choiceCheck,
          words: 'Right: the slope is 4.\n\nNow this.'
        })
        return { sessionId: 'x' }
      }
    ])
    await makeRunner(backend).start(s.id)
    const teacher = repo.listMessages(s.id).filter((m) => m.role === 'teacher')
    expect(teacher.map((m) => m.markdown)).toEqual(['Right: the slope is 4.\n\nNow this.'])
    expect(repo.pendingCheck(s.id)!.messageSeq).toBe(teacher[0].seq)
    const shown = updates
      .filter((u) => u.kind === 'text-delta')
      .map((u) => (u.data as { markdown: string }).markdown)
    expect(shown).toEqual([
      'Right: the slope',
      'Right: the slope is 4.',
      'Right: the slope is 4.\n\nNow this.'
    ])
  })

  it('takes the words of a refused check off the screen, and ignores words after a posed one', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        req.onText('First.')
        req.onWords?.('Half a')
        const bad = await req.onToolCall('ask_check', { ...choiceCheck, correctIndex: 9 })
        expect(bad.isError).toBe(true)
        await req.onToolCall('ask_check', choiceCheck)
        req.onWords?.('A second check')
        return { sessionId: 'x' }
      }
    ])
    await makeRunner(backend).start(s.id)
    const shown = updates
      .filter((u) => u.kind === 'text-delta')
      .map((u) => (u.data as { markdown: string }).markdown)
    expect(shown).toEqual(['First.', 'First.\n\nHalf a', 'First.', 'First.\n\nTry this one.'])
    expect(repo.listMessages(s.id).at(-1)!.markdown).toBe('First.\n\nTry this one.')
  })

  it('keeps where a conversation started, so compaction counts only what the lesson adds', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const turn =
      (r: Partial<TurnResult>): Step =>
      async (req) => {
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'c1', ...r }
      }
    const backend = new FakeBackend([
      turn({ contextTokens: 18_000, baseTokens: 17_500 }),
      turn({ contextTokens: 47_000 })
    ])
    const compact = vi.fn(async () => 'notes')
    const runner = new TurnRunner({ repo, backend, emit: (u) => updates.push(u), compact })
    await runner.start(s.id)
    expect(repo.getSession(s.id)!.contextBase).toBe(17_500)
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    // A resumed run reports no start of its own: the first one stands.
    expect(backend.calls[1].resumeId).toBe('c1')
    expect(repo.getSession(s.id)).toMatchObject({ contextTokens: 47_000, contextBase: 17_500 })
  })
})

describe('prompt and tools by phase (token fix 2026-12-15)', () => {
  const plain = (backend: ModelBackend): TurnRunner =>
    new TurnRunner({ repo, backend, emit: (u) => updates.push(u) })
  const PROBING = '# Phase 1: Probing'

  it('a lesson that starts by probing keeps the full prompt for its whole conversation', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([
      probeAndPlan,
      async (req) => {
        await req.onToolCall('set_current_node', { id: 'n1' })
        await req.onToolCall('ask_check', choiceCheck)
        return { sessionId: 'x' }
      }
    ])
    const runner = plain(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Start the lesson.')
    expect(backend.calls[0].systemPrompt).toContain(PROBING)
    expect(backend.calls[1].resumeId).toBe('x')
    // Claude Code would keep the first prompt anyway; sending the same one changes nothing.
    expect(backend.calls[1].systemPrompt).toBe(backend.calls[0].systemPrompt)
    // The tools follow the phase: the probe's tools while probing, teaching's once it starts.
    expect(backend.calls[0].tools).toContain('probe_done')
    expect(backend.calls[0].tools).toContain('set_plan')
    expect(backend.calls[0].tools).not.toContain('lesson_done')
    expect(backend.calls[1].tools).toContain('lesson_done')
    expect(backend.calls[1].tools).toContain('set_current_node')
    expect(backend.calls[1].tools).not.toContain('probe_done')
  })

  it('a conversation that starts while teaching leaves out the probing section', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    repo.updateSession(s.id, {
      probe: { goal: 'g', strands: [] } as unknown as Session['probe'],
      plan: [{ id: 'n1', title: 'A', dependsOn: [], status: 'current' }],
      currentNodeId: 'n1',
      phase: 'teaching'
    })
    const backend = new FakeBackend([textThenCheck('One', 't1'), textThenCheck('Two', 't1')])
    const runner = plain(backend)
    await runner.message(s.id, 'go on')
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    expect(backend.calls[0].resumeId).toBeNull()
    expect(backend.calls[0].systemPrompt).not.toContain(PROBING)
    expect(backend.calls[0].systemPrompt).toContain('# Phase 3: Teaching')
    expect(backend.calls[1].resumeId).toBe('t1')
    expect(backend.calls[1].systemPrompt).toBe(backend.calls[0].systemPrompt)
  })

  it('a conversation it does not know (the app restarted) gets the prompt with every section', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    repo.updateSession(s.id, {
      probe: { goal: 'g', strands: [] } as unknown as Session['probe'],
      plan: [{ id: 'n1', title: 'A', dependsOn: [], status: 'current' }],
      currentNodeId: 'n1',
      phase: 'teaching',
      sdkSessionId: 'from-before'
    })
    const backend = new FakeBackend([textThenCheck('One', 'from-before')])
    await plain(backend).message(s.id, 'go on')
    expect(backend.calls[0].resumeId).toBe('from-before')
    expect(backend.calls[0].systemPrompt).toContain(PROBING)
  })

  it('with study time on, the probing turn has no set_plan, and the go press may suggest a voice', async () => {
    const s = repo.createSession('Goal', 'sonnet', 'high', 'lesson', [], { ownStart: true })
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('probe_done', probeArgs)
        req.onText('Found it.')
        return { sessionId: 'p' }
      },
      async (req) => {
        await req.onToolCall('set_plan', planArgs)
        return { sessionId: 'p' }
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'S',
      pauseForSitting: true
    })
    await runner.start(s.id)
    expect(backend.calls[0].tools).not.toContain('set_plan')
    await runner.plan(s.id)
    expect(backend.calls[1].tools).toContain('set_plan')
    expect(backend.calls[1].tools).toContain('suggest_style')
    expect(backend.calls[1].tools).not.toContain('ask_check')
  })
})

describe('a continuing conversation gets a shorter header (token fix 2026-12-15)', () => {
  it('gives the goal once in the first turn, and the lesson-length request in full once', async () => {
    const s = repo.createSession('Distance from a point to a plane', 'sonnet')
    const backend = new FakeBackend([textThenCheck('Q1'), textThenCheck('Q2'), textThenCheck('Q3')])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      pauseForSitting: true
    })
    await runner.start(s.id)
    // The first turn names the goal once, in his own words.
    const first = backend.calls[0].text
    expect(first).not.toContain('Goal: ')
    expect(first).toContain('Distance from a point to a plane')
    expect(first).toContain(LESSON_LENGTH_LINE)

    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    const second = backend.calls[1]
    expect(second.resumeId).toBe('sdk1')
    expect(second.text).toContain('Goal: Distance from a point to a plane')
    expect(second.text).not.toContain(LESSON_LENGTH_LINE)
    expect(second.text).toContain(LESSON_LENGTH_AGAIN)
    // The saved input keeps the whole header, for a retry or a fresh conversation.
    expect(repo.getLastInput(s.id)!.text).toContain(LESSON_LENGTH_LINE)

    // A conversation that starts afresh (its copy was lost) gets the request in full again.
    repo.updateSession(s.id, { sdkSessionId: null })
    await runner.answer(s.id, repo.pendingCheck(s.id)!.id, { choiceIndex: 0 })
    const third = backend.calls[2]
    expect(third.resumeId).toBeNull()
    expect(third.text).toContain(LESSON_LENGTH_LINE)
  })
})
