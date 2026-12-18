import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import {
  BackendError,
  type ModelBackend,
  type ToolResult,
  type TurnRequest,
  type TurnResult
} from '../../src/main/engine/model-backend'
import { regradable, TurnRunner } from '../../src/main/engine/turn-runner'
import {
  validateToolCall,
  type ToolContext,
  type ValidationResult
} from '../../src/core/engine/validate-tools'
import { buildReplay } from '../../src/core/engine/replay'
import { understood } from '../../src/core/marks/understood'
import { buildSystemPrompt } from '../../src/main/engine/build-system-prompt'
import { lessonTools } from '../../src/core/engine/phase-tools'
import type { Check } from '../../src/core/types'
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

/** The tutor's key is wrong: it says the second option is right, when the first is. */
const wrongKey = {
  words: 'Try this one.',
  kind: 'choice',
  prompt: 'Which vector is normal to 2x - y + 3z = 5?',
  options: ['(2, -1, 3)', '(5, 0, 0)'],
  correctIndex: 1,
  explanation: 'The constant term.'
}

const poses: Step = async (req) => {
  const r = await req.onToolCall('ask_check', wrongKey)
  expect(r.isError).toBeFalsy()
  return { sessionId: 'sdk1' }
}

/** The check id the answer turn names on its "Graded" line. */
const idIn = (text: string): string => /check id ([\w-]+)/.exec(text)![1]

const REASON = 'The normal vector is made of the coefficients, so (2, -1, 3) is right.'

let repo: SessionsRepo
let updates: TurnUpdate[]
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  updates = []
})
const makeRunner = (backend: ModelBackend): TurnRunner =>
  new TurnRunner({ repo, backend, emit: (u) => updates.push(u), systemPrompt: 'SYSTEM' })

/** A lesson whose first check (with the wrong key) he has answered rightly, so it reads wrong. */
async function answeredWrongly(
  next: Step
): Promise<{ id: string; sessionId: string; backend: FakeBackend; runner: TurnRunner }> {
  const s = repo.createSession('Goal', 'sonnet')
  const backend = new FakeBackend([poses, next])
  const runner = makeRunner(backend)
  await runner.start(s.id)
  const c = repo.pendingCheck(s.id)!
  await runner.answer(s.id, c.id, { choiceIndex: 0, confidence: 100 })
  return { id: c.id, sessionId: s.id, backend, runner }
}

describe('the tutor overrules a wrong automatic mark', () => {
  it('re-marks the check once the turn is saved, keeps the old mark and reason, and shows it', async () => {
    let result: ToolResult | undefined
    const { id, sessionId, backend } = await answeredWrongly(async (req) => {
      result = await req.onToolCall('regrade', {
        checkId: idIn(req.text),
        verdict: 'correct',
        reason: REASON
      })
      // Not saved before the turn is.
      expect(repo.getCheck(idIn(req.text))!.verdict).toBe('incorrect')
      req.onText('My key was wrong: you were right.')
      return { sessionId: 'sdk1' }
    })
    expect(backend.calls[1].text).toContain(`Graded: incorrect (automatically; check id ${id})`)
    expect(backend.calls[1].tools).toContain('regrade')
    expect(result!.isError).toBeFalsy()

    const c = repo.getCheck(id)!
    expect(c.verdict).toBe('correct')
    expect(c.regrade).toMatchObject({ from: 'incorrect', reason: REASON })
    // The lesson screen hears about it like any change to a check.
    const sent = updates.filter((u) => u.kind === 'check').map((u) => u.data as Check)
    expect(sent.at(-1)).toMatchObject({ id, verdict: 'correct', regrade: { reason: REASON } })
    // Everything read from the checks follows the new mark: the replay, and "understood".
    expect(buildReplay(repo.listMessages(sessionId), repo.listChecks(sessionId), 'next')).toContain(
      `You re-marked it correct (was incorrect): ${REASON}`
    )
    expect(regradable(repo.listChecks(sessionId))).toEqual([
      { id, verdict: 'correct', regraded: true }
    ])
  })

  it('undoes nothing it never saved: a failed turn leaves the automatic mark as it was', async () => {
    const { id } = await answeredWrongly(async (req) => {
      await req.onToolCall('regrade', {
        checkId: idIn(req.text),
        verdict: 'correct',
        reason: REASON
      })
      throw new BackendError('busy', 'overloaded')
    })
    expect(repo.getCheck(id)).toMatchObject({ verdict: 'incorrect' })
    expect(repo.getCheck(id)!.regrade).toBeUndefined()
  })

  it('re-marks a check once only, never flipping it back', async () => {
    const results: ToolResult[] = []
    const { id, sessionId, runner, backend } = await answeredWrongly(async (req) => {
      const args = { checkId: idIn(req.text), verdict: 'correct', reason: REASON }
      results.push(await req.onToolCall('regrade', args))
      // Twice in one turn is refused too.
      results.push(await req.onToolCall('regrade', args))
      req.onText('Re-marked.')
      return { sessionId: 'sdk1' }
    })
    expect(results.map((r) => !!r.isError)).toEqual([false, true])
    backend.push(async (req) => {
      results.push(
        await req.onToolCall('regrade', {
          checkId: id,
          verdict: 'incorrect',
          reason: 'On second thoughts it was wrong after all.'
        })
      )
      req.onText('Carry on.')
      return { sessionId: 'sdk1' }
    })
    await runner.message(sessionId, 'Thanks')
    expect(results[2].isError).toBe(true)
    expect(results[2].text).toMatch(/already been re-marked/)
    expect(repo.getCheck(id)!.verdict).toBe('correct')
  })
})

describe('regrade validation', () => {
  const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
    phase: 'teaching',
    pendingCheckId: null,
    hasProbe: true,
    planIds: [],
    regradable: [{ id: 'c1', verdict: 'incorrect', regraded: false }],
    ...over
  })
  const call = (args: Record<string, unknown>, over?: Partial<ToolContext>): ValidationResult =>
    validateToolCall(
      'regrade',
      { checkId: 'c1', verdict: 'correct', reason: REASON, ...args },
      ctx(over)
    )

  it('accepts a recent automatic mark, with its reason trimmed', () => {
    expect(call({ reason: `  ${REASON}  ` })).toEqual({
      ok: true,
      value: { name: 'regrade', args: { checkId: 'c1', verdict: 'correct', reason: REASON } }
    })
  })

  it('refuses an unknown or old check, one already re-marked, no change, no reason, and a finished lesson', () => {
    expect(call({ checkId: 'old' })).toMatchObject({ ok: false })
    expect(
      call({}, { regradable: [{ id: 'c1', verdict: 'incorrect', regraded: true }] })
    ).toMatchObject({
      ok: false
    })
    expect(call({ verdict: 'incorrect' })).toMatchObject({ ok: false })
    expect(call({ reason: 'x' })).toMatchObject({ ok: false })
    expect(call({ verdict: 'maybe' })).toMatchObject({ ok: false })
    expect(call({}, { phase: 'done' })).toMatchObject({ ok: false })
  })

  it('is no tool of practice sessions', () => {
    const practice = {
      open: null,
      owed: [],
      heEnded: false,
      hintAsked: false,
      stage: 'warm-up' as const,
      done: false
    }
    expect(call({}, { practice })).toMatchObject({ ok: false })
  })

  it('only his last few answers, and only automatic marks of choice and maths', () => {
    const at = (id: string, over: Partial<Check>): Check => ({
      id,
      sessionId: 's',
      messageSeq: 1,
      kind: 'choice',
      prompt: 'p',
      answer: { choiceIndex: 0 },
      verdict: 'incorrect',
      createdAt: '',
      ...over
    })
    const checks = [
      at('old', {}),
      at('dk', { answer: { dontKnow: true } }),
      at('explain', { kind: 'explain', verdict: 'judge' }),
      at('math', { kind: 'math', answer: { latex: 'x' }, verdict: 'correct' }),
      at('aside', { answer: { skipped: true }, verdict: null }),
      at('open', { answer: undefined, verdict: undefined })
    ]
    expect(regradable(checks)).toEqual([{ id: 'math', verdict: 'correct', regraded: false }])
  })
})

describe('the tutor is told about it', () => {
  it('in the checks section of every lesson prompt, and only where answers are read', () => {
    for (const phase of ['probing', 'teaching'] as const) {
      expect(buildSystemPrompt(phase)).toContain('call `regrade` once')
      expect(lessonTools(phase, { holdPlan: false, styleWanted: false })).toContain('regrade')
    }
    expect(lessonTools('done', { holdPlan: false, styleWanted: false })).not.toContain('regrade')
  })

  it('a re-marked check counts as he now stands', () => {
    const c = (verdict: 'correct' | 'incorrect'): Check => ({
      id: verdict,
      sessionId: 's',
      messageSeq: 1,
      kind: 'choice',
      prompt: 'p',
      answer: { choiceIndex: 0, confidence: 90 },
      verdict,
      createdAt: ''
    })
    const before = [c('correct'), c('correct'), c('incorrect')]
    expect(understood(before)).toBe(false)
    expect(
      understood([
        ...before.slice(0, 2),
        { ...c('correct'), regrade: { from: 'incorrect', reason: 'r', at: '' } }
      ])
    ).toBe(true)
  })
})
