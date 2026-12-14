import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { ChatGptConnect } from '../../src/main/ai/chatgpt-connect'
import type { LoginChild } from '../../src/main/setup/sign-in'
import type { ChatGptState, CodexLogin } from '../../src/core/ai/codex-events'

class FakeChild extends EventEmitter implements LoginChild {
  killed = false
  stdin = Object.assign(new EventEmitter(), { write: (): void => undefined })
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  kill(): void {
    this.killed = true
  }
}

const ENV = { PATH: '/bin', HOME: '/Users/u', CODEX_HOME: '/data/codex' }
const AUTH_URL = 'https://auth.openai.com/oauth/authorize?x=1'

function setup(codex: string | null = '/x/codex'): {
  c: ChatGptConnect
  states: ChatGptState[]
  children: FakeChild[]
  spawn: ReturnType<typeof vi.fn>
  setStatus: (s: CodexLogin) => void
} {
  let current: CodexLogin = 'signed-out'
  const children: FakeChild[] = []
  const states: ChatGptState[] = []
  const spawn = vi.fn(() => {
    const child = new FakeChild()
    children.push(child)
    return child
  })
  const c = new ChatGptConnect({
    spawn,
    codex: () => codex,
    env: () => ENV,
    status: async () => current,
    now: () => Date.now(),
    setInterval: (f, ms) => setInterval(f, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    onState: (s) => states.push(s)
  })
  return { c, states, children, spawn, setStatus: (s) => (current = s) }
}

describe('ChatGptConnect', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
  })
  afterEach(() => vi.useRealTimers())

  it('runs `codex login` with the given environment and waits', () => {
    const { c, states, spawn } = setup()
    c.start()
    expect(spawn).toHaveBeenCalledWith('/x/codex', ['login'], { env: ENV })
    expect(states.at(-1)).toEqual({ step: 'waiting', since: 1_000_000, hasUrl: false })
  })

  it('keeps the first sign-in address but never sends it out', () => {
    const { c, states, children } = setup()
    c.start()
    children[0].stdout.emit('data', 'Starting local login server on http://localhost:1455.\n')
    children[0].stderr.emit('data', `navigate to this URL:\n\n${AUTH_URL} \n`)
    children[0].stdout.emit('data', 'https://auth.openai.com/other \n')
    expect(states.at(-1)).toEqual({ step: 'waiting', since: 1_000_000, hasUrl: true })
    expect(c.address()).toBe(AUTH_URL)
    expect(JSON.stringify(states)).not.toContain('auth.openai.com')
  })

  it('waits for the end of an address split across chunks', () => {
    const { c, children } = setup()
    c.start()
    children[0].stdout.emit('data', 'https://auth.openai.com/oauth/auth')
    expect(c.address()).toBeUndefined()
    children[0].stdout.emit('data', 'orize?x=1\n')
    expect(c.address()).toBe(AUTH_URL)
  })

  it('finishes when the status says ChatGPT, and kills the login', async () => {
    const { c, states, children, setStatus } = setup()
    c.start()
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)?.step).toBe('waiting')
    setStatus('chatgpt')
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)).toEqual({ step: 'status', login: 'chatgpt' })
    expect(children[0].killed).toBe(true)
    expect(c.address()).toBeUndefined()
    const n = states.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(states.length).toBe(n)
  })

  it('an API-key sign-in does not finish it', async () => {
    const { c, states, setStatus } = setup()
    c.start()
    setStatus('api-key')
    await vi.advanceTimersByTimeAsync(4000)
    expect(states.at(-1)?.step).toBe('waiting')
  })

  it('stops after five minutes and kills the login', async () => {
    const { c, states, children } = setup()
    c.start()
    await vi.advanceTimersByTimeAsync(299_000)
    expect(states.at(-1)?.step).toBe('waiting')
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'timed-out', login: 'signed-out' })
    expect(children[0].killed).toBe(true)
  })

  it('a login that exits still signed out failed', async () => {
    const { c, states, children } = setup()
    c.start()
    children[0].emit('exit', 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'exited', login: 'signed-out' })
  })

  it('a login that exits after signing in succeeded', async () => {
    const { c, states, children, setStatus } = setup()
    c.start()
    setStatus('chatgpt')
    children[0].emit('exit', 0)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toEqual({ step: 'status', login: 'chatgpt' })
  })

  it('a spawn error counts as exited', async () => {
    const { c, states, children, setStatus } = setup()
    c.start()
    setStatus('missing')
    children[0].emit('error', new Error('ENOENT'))
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'exited', login: 'missing' })
  })

  it('a spawn that throws fails at once', () => {
    const states: ChatGptState[] = []
    const throwing = new ChatGptConnect({
      spawn: () => {
        throw new Error('EBADF')
      },
      codex: () => '/x/codex',
      env: () => ENV,
      status: async () => 'signed-out',
      now: () => Date.now(),
      setInterval: (f, ms) => setInterval(f, ms),
      clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
      onState: (s) => states.push(s)
    })
    throwing.start()
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'exited', login: 'signed-out' })
  })

  it('cancel kills the login', () => {
    const { c, states, children } = setup()
    c.start()
    c.cancel()
    expect(children[0].killed).toBe(true)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'cancelled', login: 'signed-out' })
  })

  it('cancel with nothing running does nothing', () => {
    const { c, states } = setup()
    c.cancel()
    expect(states).toEqual([])
  })

  it('a killed login after cancel adds no second state', async () => {
    const { c, states, children } = setup()
    c.start()
    c.cancel()
    const n = states.length
    children[0].emit('exit', null)
    await vi.advanceTimersByTimeAsync(5000)
    expect(states.length).toBe(n)
  })

  it('a second start while waiting spawns nothing', () => {
    const { c, spawn } = setup()
    c.start()
    c.start()
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('can start again after a failure', () => {
    const { c, spawn } = setup()
    c.start()
    c.cancel()
    c.start()
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('busy while a login runs', async () => {
    const { c, setStatus } = setup()
    expect(c.busy()).toBe(false)
    c.start()
    expect(c.busy()).toBe(true)
    setStatus('chatgpt')
    await vi.advanceTimersByTimeAsync(2000)
    expect(c.busy()).toBe(false)
  })

  it('no program reports missing and spawns nothing', () => {
    const { c, states, spawn } = setup(null)
    c.start()
    expect(spawn).not.toHaveBeenCalled()
    expect(states).toEqual([{ step: 'status', login: 'missing' }])
  })

  it('a pipe error never escapes', () => {
    const { c, children } = setup()
    c.start()
    expect(() => {
      children[0].stdin.emit('error', new Error('EPIPE'))
      children[0].stdout.emit('error', new Error('x'))
      children[0].stderr.emit('error', new Error('x'))
    }).not.toThrow()
  })

  it('check: the waiting state while a login runs, else one look at the status', async () => {
    const { c, children, setStatus } = setup()
    expect(await c.check()).toEqual({ step: 'status', login: 'signed-out' })
    c.start()
    expect(await c.check()).toEqual({ step: 'waiting', since: 1_000_000, hasUrl: false })
    children[0].stdout.emit('data', `${AUTH_URL}\n`)
    expect(await c.check()).toEqual({ step: 'waiting', since: 1_000_000, hasUrl: true })
    c.cancel()
    setStatus('chatgpt')
    expect(await c.check()).toEqual({ step: 'status', login: 'chatgpt' })
  })
})
