/**
 * Project instructions and the programming suggestion (v0.3.0 design §1 and §3): the project and
 * programming sections reach the tutor only in projects, and a lesson that teaches a runnable
 * language is offered a project once, which only his click can accept.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import type { ModelBackend, TurnRequest, TurnResult } from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import { buildSystemPrompt } from '../../src/main/engine/build-system-prompt'
import { turnHeader } from '../../src/core/engine/turn-input'
import type { TurnUpdate } from '../../src/shared/ipc'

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

const PROJECT = '# This lesson is a project'
const PROGRAMMING = '# This project is a program'
const probeArgs = {
  goal: 'g',
  strands: [{ name: 'Loops', floor: 'f', ceiling: 'c', misconceptions: [], buildFrom: 'b' }]
}
const plan = (codeLanguage?: string): object => ({
  nodes: [
    { id: 'n1', title: 'Variables', dependsOn: [] },
    { id: 'n2', title: 'Loops', dependsOn: ['n1'] }
  ],
  ...(codeLanguage ? { codeLanguage } : {})
})
const offerQuestion = {
  words: 'Before we start: this could be a small project instead.',
  question: 'Shall we make it a project?',
  options: ['Make it a project', 'Keep it a lesson', 'Don’t ask again'],
  single: true
}

let repo: SessionsRepo
let updates: TurnUpdate[]
let backend: FakeBackend
let runner: TurnRunner
/** Every tool result of the last turns, by tool name. */
let results: Array<{ name: string; text: string; isError?: boolean }>

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  updates = []
  results = []
  backend = new FakeBackend([])
  // No fixed system prompt: the real one is built, sections and all.
  runner = new TurnRunner({ repo, backend, emit: (u) => updates.push(u) })
})

/** A scripted turn: some text, then these tool calls in order. */
const turn =
  (calls: Array<[string, object]>, sessionId = 'sdk'): Step =>
  async (req) => {
    req.onText('Right.')
    for (const [name, args] of calls) {
      const r = await req.onToolCall(name, args)
      results.push({ name, ...r })
    }
    return { sessionId }
  }

/** A lesson probed and waiting for its plan, with a first conversation already under way. */
async function probed(opts: { isProject?: boolean } = {}): Promise<string> {
  const s = repo.createSession('Learn Python', 'sonnet', 'high', 'lesson', [], opts)
  backend.push(turn([['probe_done', probeArgs]]))
  await runner.start(s.id)
  return s.id
}

const resultOf = (name: string): string =>
  [...results].reverse().find((r) => r.name === name)?.text ?? ''

describe('project instructions', () => {
  it('a project started from the start box has the project section in its system prompt', async () => {
    const s = repo.createSession('A weather station', 'sonnet', 'high', 'lesson', [], {
      isProject: true
    })
    backend.push(turn([['probe_done', probeArgs]]))
    await runner.start(s.id)
    expect(backend.calls[0].systemPrompt).toContain(PROJECT)
    expect(backend.calls[0].systemPrompt).not.toContain(PROGRAMMING)
    expect(backend.calls[0].tools).toContain('set_done_card')
  })

  it('a lesson gets neither section', async () => {
    await probed()
    expect(backend.calls[0].systemPrompt).not.toContain(PROJECT)
    expect(backend.calls[0].tools).not.toContain('set_done_card')
  })

  it('buildSystemPrompt adds the sections asked for, each once', () => {
    const p = buildSystemPrompt('probing', { project: true, programming: true })
    expect(p.split(PROJECT)).toHaveLength(2)
    expect(p.split(PROGRAMMING)).toHaveLength(2)
    expect(p).toContain('`set_done_card`')
    expect(buildSystemPrompt('probing')).not.toContain(PROJECT)
  })

  it("a code project's first plan with a runnable language brings the programming section once", async () => {
    const id = await probed({ isProject: true })
    backend.push(
      turn([
        ['set_done_card', { title: 'A quiz', points: ['a', 'b', 'c'], agreed: true }],
        ['set_plan', plan('python')]
      ])
    )
    await runner.message(id, 'Looks good.')
    expect(resultOf('set_plan')).toContain(PROGRAMMING)
    backend.push(turn([['set_plan', plan('python')]]))
    await runner.message(id, 'Change it a little.')
    expect(resultOf('set_plan')).not.toContain(PROGRAMMING)
  })

  it('the header carries the done card, so a fresh conversation knows it', () => {
    const s = repo.createSession('A quiz', 'sonnet', 'high', 'lesson', [], { isProject: true })
    repo.setDoneCard(s.id, { title: 'A quiz', points: ['a', 'b', 'c'], agreed: true, version: 1 })
    expect(turnHeader(repo.getSession(s.id)!)).toMatch(/Done card \(agreed\): A quiz/)
  })
})

describe('the programming suggestion', () => {
  it("a lesson's first plan with a runnable language asks for the offer and marks it made", async () => {
    const id = await probed()
    backend.push(
      turn([
        ['set_plan', plan('python')],
        ['ask_question', offerQuestion]
      ])
    )
    await runner.message(id, 'Fine.')
    expect(resultOf('set_plan')).toMatch(/project/i)
    expect(resultOf('set_plan')).toMatch(/ask_question/)
    expect(resultOf('ask_question')).not.toMatch(/error/i)
    expect(repo.getSession(id)!.projectOffer).toBe('offered')
  })

  it('the offer needs exactly three choices', async () => {
    const id = await probed()
    backend.push(
      turn([
        ['set_plan', plan('python')],
        ['ask_question', { ...offerQuestion, options: ['Yes', 'No'] }],
        ['ask_question', offerQuestion]
      ])
    )
    await runner.message(id, 'Fine.')
    const asks = results.filter((r) => r.name === 'ask_question')
    expect(asks[0].isError).toBe(true)
    expect(asks[1].isError).toBeFalsy()
  })

  for (const language of ['sql', 'git']) {
    it(`${language}: no offer`, async () => {
      const id = await probed()
      backend.push(turn([['set_plan', plan(language)]]))
      await runner.message(id, 'Fine.')
      expect(resultOf('set_plan')).not.toMatch(/ask_question/)
      expect(repo.getSession(id)!.projectOffer).toBe('none')
    })
  }

  it('no language: no offer', async () => {
    const id = await probed()
    backend.push(turn([['set_plan', plan()]]))
    await runner.message(id, 'Fine.')
    expect(resultOf('set_plan')).not.toMatch(/ask_question/)
  })

  it('with the setting off: no offer', async () => {
    repo.setSuggestProjectsForCode(false)
    const id = await probed()
    backend.push(turn([['set_plan', plan('python')]]))
    await runner.message(id, 'Fine.')
    expect(resultOf('set_plan')).not.toMatch(/ask_question/)
  })

  it('a project is never offered to become one', async () => {
    const id = await probed({ isProject: true })
    backend.push(
      turn([
        ['set_done_card', { title: 'A quiz', points: ['a', 'b', 'c'], agreed: true }],
        ['set_plan', plan('python')]
      ])
    )
    await runner.message(id, 'Fine.')
    expect(resultOf('set_plan')).not.toMatch(/Keep it a lesson|keep it a lesson/)
  })

  /** Makes the offer and gives back the lesson and the offer question's id. */
  async function offered(): Promise<{ id: string; checkId: string }> {
    const id = await probed()
    backend.push(
      turn([
        ['set_plan', plan('python')],
        ['ask_question', offerQuestion]
      ])
    )
    await runner.message(id, 'Fine.')
    return { id, checkId: repo.pendingCheck(id)!.id }
  }

  it('is never made twice', async () => {
    const { id, checkId } = await offered()
    backend.push(turn([['set_current_node', { id: 'n1' }]]))
    await runner.answer(id, checkId, { text: 'Keep it a lesson' })
    expect(repo.getSession(id)!.projectOffer).toBe('declined')
    backend.push(turn([['set_plan', plan('rust')]]))
    await runner.message(id, 'Can we switch to Rust?')
    expect(resultOf('set_plan')).not.toMatch(/ask_question/)
  })

  it('"Make it a project" moves it into his project role, so no lesson shape is left', async () => {
    runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      personas: {
        resolve: () => ({ persona: { id: 'guided', name: 'Guided', description: '', body: 'B' } }),
        projectDefaultId: () => 'role:supervisor'
      }
    })
    const { id, checkId } = await offered()
    backend.push(turn([['ask_question', { words: 'Ideas.', question: 'Which one?' }]]))
    await runner.answer(id, checkId, { text: 'Make it a project' })
    expect(repo.getSession(id)!.persona).toBe('role:supervisor')
  })

  it('"Make it a project" makes it one, sets the plan aside and sends the project section', async () => {
    const { id, checkId } = await offered()
    backend.push(turn([['ask_question', { words: 'Ideas.', question: 'Which one?' }]]))
    await runner.answer(id, checkId, { text: 'Make it a project' })
    const s = repo.getSession(id)!
    expect(s.isProject).toBe(true)
    expect(s.plan).toBeNull()
    expect(s.phase).toBe('planning')
    const last = backend.calls[backend.calls.length - 1]
    expect(last.text).toContain(PROJECT)
    // The conversation goes on with the instructions it started with; the section came in the turn.
    expect(last.systemPrompt).not.toContain(PROJECT)
    expect(last.tools).toContain('set_done_card')
    expect(updates.some((u) => u.kind === 'project')).toBe(true)
    // The plan now waits for the card.
    backend.push(turn([['set_plan', plan('python')]]))
    await runner.message(id, 'The quiz one.')
    expect(results[results.length - 1].isError).toBe(true)
  })

  it('"Keep it a lesson" starts teaching the plan', async () => {
    const { id, checkId } = await offered()
    backend.push(turn([['set_current_node', { id: 'n1' }]]))
    await runner.answer(id, checkId, { text: 'Keep it a lesson' })
    expect(repo.getSession(id)).toMatchObject({ isProject: false, phase: 'teaching' })
    expect(repo.suggestProjectsForCode()).toBe(true)
  })

  it('"Don\'t ask again" turns the suggestion off', async () => {
    const { id, checkId } = await offered()
    backend.push(turn([['set_current_node', { id: 'n1' }]]))
    await runner.answer(id, checkId, { text: 'Don’t ask again' })
    expect(repo.getSession(id)!.isProject).toBe(false)
    expect(repo.suggestProjectsForCode()).toBe(false)
  })

  it('the tutor cannot make a lesson a project itself', async () => {
    const id = await probed()
    // An ordinary question whose first choice reads the same is not the offer.
    backend.push(turn([['ask_question', offerQuestion]]))
    await runner.message(id, 'Hi.')
    const q = repo.pendingCheck(id)!
    backend.push(turn([['set_plan', { ...plan('python'), isProject: true }]]))
    await runner.answer(id, q.id, { text: 'Make it a project' })
    expect(repo.getSession(id)!.isProject).toBe(false)
  })
})
