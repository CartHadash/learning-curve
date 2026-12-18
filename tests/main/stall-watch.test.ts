import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest,
  type TurnResult
} from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import {
  SLOW_STALL_LIMIT_MS,
  STALL_LIMIT_MS,
  StallWatch,
  stallLimitFor
} from '../../src/main/engine/stall-watch'

const MIN = 60_000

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

const check = {
  words: 'Try this one.',
  kind: 'choice',
  prompt: 'Pick one.',
  options: ['a', 'b'],
  correctIndex: 0,
  explanation: 'Because.'
}

/** A run that never answers: like a hung server, it ends only when the turn is aborted. */
const hangs: Step = (req) =>
  new Promise((_, reject) =>
    req.signal!.addEventListener('abort', () => reject(new BackendError('stopped', 'Stopped.')))
  )

/** A run that writes a little, then goes silent for good. */
const writesThenHangs: Step = (req) => {
  req.onText('Let me think…')
  return hangs(req)
}

/** A run that thinks for `minutes`, showing a sign of life each minute, then poses a check. */
const thinksFor =
  (minutes: number): Step =>
  async (req) => {
    for (let i = 0; i < minutes; i++) {
      await new Promise((r) => setTimeout(r, MIN))
      req.onActivity?.()
    }
    await req.onToolCall('ask_check', check)
    return { sessionId: 'sdk1' }
  }

describe('StallWatch', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('fires once the backend has been silent for the limit, and only then', () => {
    const onStall = vi.fn()
    const w = new StallWatch({ limitMs: 3 * MIN, onStall })
    w.start()
    vi.advanceTimersByTime(3 * MIN - 10_000)
    expect(onStall).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(onStall).toHaveBeenCalledTimes(1)
    expect(w.stalled).toBe(true)
    vi.advanceTimersByTime(10 * MIN)
    expect(onStall).toHaveBeenCalledTimes(1)
  })

  it('any sign of life starts the silence again', () => {
    const onStall = vi.fn()
    const w = new StallWatch({ limitMs: 3 * MIN, onStall })
    w.start()
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(2 * MIN)
      w.touch()
    }
    expect(onStall).not.toHaveBeenCalled()
  })

  it('never fires while the app itself is answering a tool call', () => {
    const onStall = vi.fn()
    const w = new StallWatch({ limitMs: 3 * MIN, onStall })
    w.start()
    w.begin()
    vi.advanceTimersByTime(20 * MIN)
    expect(onStall).not.toHaveBeenCalled()
    w.end()
    vi.advanceTimersByTime(3 * MIN)
    expect(onStall).toHaveBeenCalledTimes(1)
  })

  it('counts wall-clock time, so a Mac that slept through the limit stops at the first tick', () => {
    const onStall = vi.fn()
    const w = new StallWatch({ limitMs: 3 * MIN, onStall })
    w.start()
    // Asleep: the clock jumps two hours, but no timer ran meanwhile.
    vi.setSystemTime(Date.now() + 120 * MIN)
    expect(onStall).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5_000)
    expect(onStall).toHaveBeenCalledTimes(1)
  })

  it('stops looking once stopped', () => {
    const onStall = vi.fn()
    const w = new StallWatch({ limitMs: 3 * MIN, onStall })
    w.start()
    w.stop()
    vi.advanceTimersByTime(30 * MIN)
    expect(onStall).not.toHaveBeenCalled()
  })

  it('gives Claude and ChatGPT 3 minutes and slower services 6', () => {
    expect(STALL_LIMIT_MS).toBe(3 * MIN)
    expect(SLOW_STALL_LIMIT_MS).toBe(6 * MIN)
    expect(stallLimitFor('claude-sub')).toBe(STALL_LIMIT_MS)
    expect(stallLimitFor('claude-key')).toBe(STALL_LIMIT_MS)
    expect(stallLimitFor('chatgpt-sub')).toBe(SLOW_STALL_LIMIT_MS)
    expect(stallLimitFor('local')).toBe(SLOW_STALL_LIMIT_MS)
    expect(stallLimitFor('openrouter')).toBe(SLOW_STALL_LIMIT_MS)
  })
})

describe('a turn whose AI goes silent', () => {
  let repo: SessionsRepo
  beforeEach(() => {
    vi.useFakeTimers()
    const db = openDatabase(':memory:')
    migrate(db)
    repo = new SessionsRepo(db)
  })
  afterEach(() => vi.useRealTimers())

  const runner = (backend: ModelBackend, limit?: number): TurnRunner =>
    new TurnRunner({
      repo,
      backend,
      emit: () => undefined,
      systemPrompt: 'SYSTEM',
      ...(limit ? { stallLimitMs: () => limit } : {})
    })

  it('is stopped after 3 silent minutes, undone, and offered Retry with a clear sentence', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = new FakeBackend([writesThenHangs, thinksFor(0)])
    const r = runner(backend)
    const first = r.start(s.id)
    await vi.advanceTimersByTimeAsync(3 * MIN + 5_000)
    await first

    const t = repo.getTurnState(s.id)
    expect(t.status).toBe('error')
    expect(t.error).toMatch(/stopped responding/)
    expect(t.error).toMatch(/Retry/)
    expect(t.error).not.toMatch(/You stopped/)
    // The half-written reply was undone.
    expect(repo.listMessages(s.id).map((m) => m.role)).toEqual(['learner'])

    await r.retry(s.id)
    expect(repo.getTurnState(s.id).status).toBe('idle')
    expect(repo.pendingCheck(s.id)).not.toBeNull()
  })

  it('keeps going through a long think that shows signs of life', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const r = runner(new FakeBackend([thinksFor(10)]))
    const first = r.start(s.id)
    await vi.advanceTimersByTimeAsync(11 * MIN)
    await first
    expect(repo.getTurnState(s.id).status).toBe('idle')
    expect(repo.pendingCheck(s.id)).not.toBeNull()
  })

  it('streamed text counts as a sign of life too', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const step: Step = async (req) => {
      for (let i = 0; i < 8; i++) {
        await new Promise((res) => setTimeout(res, MIN))
        req.onText('word ')
      }
      await req.onToolCall('ask_check', check)
      return { sessionId: 'sdk1' }
    }
    const first = runner(new FakeBackend([step])).start(s.id)
    await vi.advanceTimersByTimeAsync(9 * MIN)
    await first
    expect(repo.getTurnState(s.id).status).toBe('idle')
  })

  it('a slow provider gets its own, longer limit', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const first = runner(new FakeBackend([hangs]), 6 * MIN).start(s.id)
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect(repo.getTurnState(s.id).status).toBe('running')
    await vi.advanceTimersByTimeAsync(MIN + 5_000)
    await first
    expect(repo.getTurnState(s.id).status).toBe('error')
  })

  it('a Mac that slept mid-turn has the turn stopped soon after waking', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const first = runner(new FakeBackend([hangs])).start(s.id)
    await vi.advanceTimersByTimeAsync(10_000)
    vi.setSystemTime(Date.now() + 8 * 60 * MIN)
    await vi.advanceTimersByTimeAsync(5_000)
    await first
    expect(repo.getTurnState(s.id).error).toMatch(/stopped responding/)
  })

  it('Stop still reads as his own stop, not as a stall', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const r = runner(new FakeBackend([hangs]))
    const first = r.start(s.id)
    await vi.advanceTimersByTimeAsync(MIN)
    r.stop(s.id)
    await first
    expect(repo.getTurnState(s.id).error).toMatch(/You stopped/)
  })
})
