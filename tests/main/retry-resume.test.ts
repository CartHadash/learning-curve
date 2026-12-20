/** Retry resumes the provider's conversation when the failed turn left it intact (v0.3.0). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest
} from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'

type Step = (req: TurnRequest) => Promise<{ sessionId: string }>
class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  script: Step[] = []
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

const EARLIER = 'Earlier, the tutor explained how tides follow the Moon.'
const ok: Step = async (req) => {
  req.onText('Good question.')
  return { sessionId: req.resumeId ?? 'sdk-new' }
}
const network: Step = async () => {
  throw new BackendError('network', 'socket hang up')
}
/** Silent until the stall watch stops it, as a run that hangs while thinking. */
const stalls: Step = (req) =>
  new Promise((_, reject) =>
    req.signal!.addEventListener('abort', () => reject(new BackendError('stopped', 'aborted')))
  )

let repo: SessionsRepo
let backend: FakeBackend
let runner: TurnRunner
let id: string

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  backend = new FakeBackend()
  runner = new TurnRunner({
    repo,
    backend,
    emit: () => undefined,
    systemPrompt: 'SYSTEM',
    stallLimitMs: () => 30
  })
  // A lesson under way, in a conversation the provider still has.
  id = repo.createSession('Tides', 'sonnet', 'high', 'lesson', []).id
  repo.updateSession(id, {
    phase: 'teaching',
    probe: { goal: 'g', strands: [] },
    plan: [{ id: 'n1', title: 'Tides', dependsOn: [], status: 'current' }],
    currentNodeId: 'n1',
    sdkSessionId: 'sdk-1'
  })
  repo.appendMessage(id, 'learner', 'Tides')
  repo.appendMessage(id, 'teacher', EARLIER)
})

describe('Retry', () => {
  /** Sends a message whose turn fails, letting a stall's timer run out. */
  const failing = async (stall: boolean): Promise<void> => {
    if (!stall) return runner.message(id, 'Why two tides a day?').catch(() => undefined)
    vi.useFakeTimers()
    try {
      const sent = runner.message(id, 'Why two tides a day?').catch(() => undefined)
      await vi.advanceTimersByTimeAsync(60_000)
      await sent
    } finally {
      vi.useRealTimers()
    }
  }

  const failsWith =
    (code: 'busy' | 'quota'): Step =>
    async () => {
      throw new BackendError(code, code)
    }
  for (const [name, fail] of [
    ['a network error', network],
    ['a busy service', failsWith('busy')],
    ['a usage limit', failsWith('quota')]
  ] as const)
    it(`after ${name}, retry resumes with the same resume id and sends only the last input`, async () => {
      backend.script.push(fail, ok)
      await failing(false)
      expect(repo.getTurnState(id).status).toBe('error')
      expect(repo.getSession(id)!.sdkSessionId).toBe('sdk-1')
      await runner.retry(id)
      const [first, again] = backend.calls
      expect(again.resumeId).toBe('sdk-1')
      expect(again.text).toBe(first.text)
      expect(again.text).toContain('Why two tides a day?')
      expect(again.text).not.toContain(EARLIER)
      expect(repo.getTurnState(id).status).toBe('idle')
    })

  it('after a lasting failure (context too long, model not found), retry replays instead of failing the same way', async () => {
    backend.script.push(async () => {
      throw new BackendError('other', 'prompt is too long')
    }, ok)
    await failing(false)
    expect(repo.getSession(id)!.sdkSessionId).toBeNull()
    await runner.retry(id)
    expect(backend.calls[1].resumeId).toBeNull()
    expect(backend.calls[1].text).toContain(EARLIER)
  })

  it('after a stall while thinking, retry replays (the stalled conversation already holds his input)', async () => {
    backend.script.push(stalls, ok)
    await failing(true)
    expect(repo.getTurnState(id).status).toBe('error')
    expect(repo.getSession(id)!.sdkSessionId).toBeNull()
    await runner.retry(id)
    expect(backend.calls[1].resumeId).toBeNull()
    expect(backend.calls[1].text).toContain(EARLIER)
    expect(repo.getTurnState(id).status).toBe('idle')
  })

  it('after he presses Stop before anything came back, the conversation is still resumed', async () => {
    backend.script.push(stalls, ok)
    const sent = runner.message(id, 'Why two tides a day?').catch(() => undefined)
    await new Promise((r) => setTimeout(r, 0))
    runner.stop(id)
    await sent
    expect(repo.getSession(id)!.sdkSessionId).toBe('sdk-1')
  })

  it('after a reply had started coming back, retry replays instead', async () => {
    backend.script.push(async (req) => {
      req.onText('The Moon pulls')
      throw new BackendError('network', 'socket hang up')
    }, ok)
    await runner.message(id, 'Why two tides a day?').catch(() => undefined)
    expect(repo.getSession(id)!.sdkSessionId).toBeNull()
    await runner.retry(id)
    expect(backend.calls[1].resumeId).toBeNull()
    expect(backend.calls[1].text).toContain(EARLIER)
  })

  it('after resume-failed, replay is still used', async () => {
    backend.script.push(async () => {
      throw new BackendError('resume-failed', 'no saved session')
    }, ok)
    await runner.message(id, 'Why two tides a day?')
    expect(backend.calls[0].resumeId).toBe('sdk-1')
    expect(backend.calls[1].resumeId).toBeNull()
    expect(backend.calls[1].text).toContain(EARLIER)
  })

  it('a conversation the provider lost is not resumed on retry', async () => {
    backend.script.push(
      async () => {
        throw new BackendError('resume-failed', 'no saved session')
      },
      network,
      ok
    )
    await runner.message(id, 'Why two tides a day?').catch(() => undefined)
    expect(repo.getSession(id)!.sdkSessionId).toBeNull()
    await runner.retry(id)
    expect(backend.calls[2].resumeId).toBeNull()
    expect(backend.calls[2].text).toContain(EARLIER)
  })
})
