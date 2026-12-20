/** The "done" card a project agrees before building starts (v0.3.0 design §3). */
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import type { ModelBackend, TurnRequest, TurnResult } from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import { lessonTools } from '../../src/core/engine/phase-tools'
import { validateToolCall, CARD_FIRST_ERROR } from '../../src/core/engine/validate-tools'
import type { TurnUpdate } from '../../src/shared/ipc'

type Step = (req: TurnRequest) => Promise<TurnResult>

class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

const probeArgs = {
  goal: 'g',
  strands: [{ name: 'Sources', floor: 'f', ceiling: 'c', misconceptions: [], buildFrom: 'b' }]
}
const planArgs = { nodes: [{ id: 'n1', title: 'Find two sources', dependsOn: [] }] }
const card = {
  title: 'A short documentary script on a made-up town',
  points: ['Tells the events in order', 'Uses two sources', 'About five minutes read aloud']
}

let repo: SessionsRepo
let updates: TurnUpdate[]

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  updates = []
})

/** A project in planning (probed, no plan yet), with his goal as the first message. */
function project(isProject = true): string {
  const s = repo.createSession('A documentary script', 'sonnet', 'high', 'lesson', [], {
    isProject
  })
  repo.updateSession(s.id, { phase: 'planning', probe: probeArgs })
  repo.appendMessage(s.id, 'learner', 'A documentary script')
  return s.id
}

/** Runs one message turn whose tool calls are these, and gives back each call's result. */
async function turn(
  id: string,
  calls: Array<[string, object]>
): Promise<Array<{ text: string; isError?: boolean }>> {
  const results: Array<{ text: string; isError?: boolean }> = []
  const backend = new FakeBackend([
    async (req) => {
      req.onText('Here is my idea.')
      for (const [name, args] of calls) results.push(await req.onToolCall(name, args))
      return { sessionId: 'sdk' }
    }
  ])
  const runner = new TurnRunner({
    repo,
    backend,
    emit: (u) => updates.push(u),
    systemPrompt: 'SYSTEM'
  })
  await runner.message(id, 'Sounds good.')
  return results
}

describe('set_done_card', () => {
  it('saves version 1, then version 2 on a change', async () => {
    const id = project()
    const [r] = await turn(id, [['set_done_card', card]])
    expect(r.isError).toBeFalsy()
    expect(repo.getSession(id)!.doneCard).toMatchObject({ ...card, agreed: false, version: 1 })
    await turn(id, [['set_done_card', { ...card, points: [...card.points, 'Has a map'] }]])
    expect(repo.getSession(id)!.doneCard).toMatchObject({ version: 2, agreed: false })
    expect(repo.getSession(id)!.doneCard!.points).toHaveLength(4)
  })

  it('remembers the message it was set on, and tells the window', async () => {
    const id = project()
    await turn(id, [['set_done_card', card]])
    const teacher = repo.listMessages(id).filter((m) => m.role === 'teacher')
    expect(repo.getSession(id)!.doneCard!.seq).toBe(teacher[teacher.length - 1].seq)
    const u = updates.find((x) => x.kind === 'project')!
    expect(u.data).toMatchObject({ isProject: true, doneCard: { version: 1 } })
  })

  it('agreed: true marks it agreed', async () => {
    const id = project()
    await turn(id, [['set_done_card', card]])
    await turn(id, [['set_done_card', { ...card, agreed: true }]])
    expect(repo.getSession(id)!.doneCard).toMatchObject({ agreed: true, version: 2 })
  })

  it('refuses set_plan in a project before the card is agreed, and the turn still ends', async () => {
    const id = project()
    const [plan] = await turn(id, [['set_plan', planArgs]])
    expect(plan.isError).toBe(true)
    expect(plan.text).toContain('Agree the done card with the learner first.')
    expect(CARD_FIRST_ERROR).toContain('Agree the done card with the learner first.')
    expect(repo.getSession(id)!.plan).toBeNull()
    expect(repo.getTurnState(id).status).toBe('idle')
  })

  it('set_plan works once the card is agreed, even in the same turn', async () => {
    const id = project()
    const [c, plan] = await turn(id, [
      ['set_done_card', { ...card, agreed: true }],
      ['set_plan', planArgs]
    ])
    expect(c.isError).toBeFalsy()
    expect(plan.isError).toBeFalsy()
    expect(repo.getSession(id)!.plan).toHaveLength(1)
  })

  it('a lesson that is not a project plans without a card, and cannot set one', async () => {
    const id = project(false)
    const [c, plan] = await turn(id, [
      ['set_done_card', card],
      ['set_plan', planArgs]
    ])
    expect(c.isError).toBe(true)
    expect(plan.isError).toBeFalsy()
    expect(repo.getSession(id)!.doneCard).toBeNull()
  })

  it('non-project lessons are not offered the tool; projects are, until the end', () => {
    const o = { holdPlan: false, styleWanted: false }
    for (const phase of ['probing', 'planning', 'teaching'] as const) {
      expect(lessonTools(phase, o)).not.toContain('set_done_card')
      expect(lessonTools(phase, { ...o, project: true })).toContain('set_done_card')
    }
    expect(lessonTools('done', { ...o, project: true })).not.toContain('set_done_card')
  })

  it('changing an agreed card shows Changed', async () => {
    const id = project()
    await turn(id, [['set_done_card', { ...card, agreed: true }]])
    expect(repo.getSession(id)!.doneCard!.changed).toBeFalsy()
    await turn(id, [['set_done_card', { ...card, points: ['Only one point', 'Two', 'Three'] }]])
    expect(repo.getSession(id)!.doneCard).toMatchObject({ changed: true, version: 2 })
  })

  it('a card that is a rubric-sized list or has empty points is refused', () => {
    const ctx = {
      phase: 'planning' as const,
      pendingCheckId: null,
      hasProbe: true,
      planIds: [],
      project: { cardAgreed: false }
    }
    expect(validateToolCall('set_done_card', { ...card, points: ['a', 'b'] }, ctx).ok).toBe(false)
    expect(
      validateToolCall(
        'set_done_card',
        { ...card, points: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
        ctx
      ).ok
    ).toBe(false)
    expect(validateToolCall('set_done_card', { ...card, points: ['a', ' ', 'c'] }, ctx).ok).toBe(
      false
    )
    expect(validateToolCall('set_done_card', card, ctx).ok).toBe(true)
  })
})
