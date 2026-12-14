import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { SignIn, type LoginChild } from '../../src/main/setup/sign-in'
import type { SignInState } from '../../src/core/setup/sign-in-plan'
import type { ClaudeStatus } from '../../src/core/types'
import { claudeEnv } from '../../src/main/engine/claude-path'

class FakeChild extends EventEmitter implements LoginChild {
  killed = false
  written: string[] = []
  stdin = Object.assign(new EventEmitter(), {
    write: (s: string): void => void this.written.push(s)
  })
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  kill(): void {
    this.killed = true
  }
}

const OUT: ClaudeStatus = { installed: true, loggedIn: false, expiresInDays: null }
const IN = (plan?: string): ClaudeStatus => ({
  installed: true,
  loggedIn: true,
  expiresInDays: null,
  email: 'a@b.c',
  ...(plan ? { plan } : {})
})

function setup(): {
  si: SignIn
  states: SignInState[]
  children: FakeChild[]
  spawn: ReturnType<typeof vi.fn>
  setStatus: (s: ClaudeStatus) => void
} {
  let current = OUT
  const children: FakeChild[] = []
  const states: SignInState[] = []
  const spawn = vi.fn(() => {
    const c = new FakeChild()
    children.push(c)
    return c
  })
  const si = new SignIn({
    spawn,
    claude: () => '/x/claude',
    env: () => ({ PATH: '/bin' }),
    status: async () => current,
    now: () => Date.now(),
    setInterval: (f, ms) => setInterval(f, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    onState: (s) => states.push(s)
  })
  return { si, states, children, spawn, setStatus: (s) => (current = s) }
}

describe('SignIn', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
  })
  afterEach(() => vi.useRealTimers())

  it('runs claude auth login --claudeai and waits', () => {
    const { si, states, spawn } = setup()
    si.start()
    expect(spawn).toHaveBeenCalledWith(
      '/x/claude',
      ['auth', 'login', '--claudeai'],
      expect.objectContaining({ env: { PATH: '/bin' } })
    )
    expect(states.at(-1)).toEqual({ step: 'waiting', since: 1_000_000 })
  })

  it('signs in when status flips', async () => {
    const { si, states, children, setStatus } = setup()
    si.start()
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)?.step).toBe('waiting')
    setStatus(IN('pro'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)).toEqual({ step: 'signed-in', email: 'a@b.c' })
    expect(children[0].killed).toBe(true)
    const n = states.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(states.length).toBe(n)
  })

  it('stops a Free plan', async () => {
    const { si, states, setStatus } = setup()
    si.start()
    setStatus(IN('free'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)).toEqual({ step: 'free-plan' })
  })

  it.each(['pro', 'max', 'team', undefined])('lets plan %s through', async (plan) => {
    const { si, states, setStatus } = setup()
    si.start()
    setStatus(IN(plan))
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)?.step).toBe('signed-in')
  })

  it('times out after five minutes and kills the process', async () => {
    const { si, states, children } = setup()
    si.start()
    await vi.advanceTimersByTimeAsync(299_000)
    expect(states.at(-1)?.step).toBe('waiting')
    await vi.advanceTimersByTimeAsync(2000)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'timed-out' })
    expect(children[0].killed).toBe(true)
  })

  it('a failed login process says so', async () => {
    const { si, states, children } = setup()
    si.start()
    children[0].emit('exit', 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'exited' })
  })

  it('a process that exits non-zero but left a signed-in status is a success', async () => {
    const { si, states, children, setStatus } = setup()
    si.start()
    setStatus(IN('pro'))
    children[0].emit('exit', 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)?.step).toBe('signed-in')
  })

  it('a spawn error counts as exited', async () => {
    const { si, states, children } = setup()
    si.start()
    children[0].emit('error', new Error('ENOENT'))
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'exited' })
  })

  it('cancel kills the process', () => {
    const { si, states, children } = setup()
    si.start()
    si.cancel()
    expect(children[0].killed).toBe(true)
    expect(states.at(-1)).toEqual({ step: 'failed', reason: 'cancelled' })
  })

  it('cancel does nothing when nothing is running', () => {
    const { si, states } = setup()
    si.cancel()
    expect(states).toEqual([])
  })

  it('a killed process after cancel does not add a second state', async () => {
    const { si, states, children } = setup()
    si.start()
    si.cancel()
    const n = states.length
    children[0].emit('exit', null)
    await vi.advanceTimersByTimeAsync(5000)
    expect(states.length).toBe(n)
  })

  it('start twice runs one login', () => {
    const { si, spawn } = setup()
    si.start()
    si.start()
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('can start again after a failure', () => {
    const { si, spawn } = setup()
    si.start()
    si.cancel()
    si.start()
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('sendCode writes the code and a newline to the login process', () => {
    const { si, children } = setup()
    si.start()
    si.sendCode('abc#123')
    expect(children[0].written).toEqual(['abc#123\n'])
  })

  it('shows the sign-in address the login prints', () => {
    const { si, states, children } = setup()
    si.start()
    children[0].stdout.emit('data', Buffer.from('Opening browser to sign in…\n'))
    children[0].stdout.emit(
      'data',
      Buffer.from(
        "If the browser didn't open, visit: https://claude.ai/oauth/x?a=1&b=2\nPaste code here > "
      )
    )
    expect(states.at(-1)).toEqual({
      step: 'waiting',
      since: 1_000_000,
      url: 'https://claude.ai/oauth/x?a=1&b=2'
    })
  })

  it('reads the address from stderr too, and only announces it once', () => {
    const { si, states, children } = setup()
    si.start()
    const n = states.length
    children[0].stderr.emit('data', 'visit: https://a.b/c\n')
    children[0].stderr.emit('data', 'visit: https://a.b/c\n')
    expect(states.length).toBe(n + 1)
  })

  it('sending a code after the login exited does nothing', async () => {
    const { si, children } = setup()
    si.start()
    children[0].emit('exit', 0)
    si.sendCode('abc')
    expect(children[0].written).toEqual([])
  })

  it('a pipe error never escapes', () => {
    const { si, children } = setup()
    si.start()
    expect(() => {
      children[0].stdin.emit('error', new Error('EPIPE'))
      children[0].stdout.emit('error', new Error('x'))
      children[0].stderr.emit('error', new Error('x'))
    }).not.toThrow()
    expect(children[0].stdin.listenerCount('error')).toBeGreaterThan(0)
  })

  it('sendCode with nothing running does nothing', () => {
    const { si } = setup()
    expect(() => si.sendCode('x')).not.toThrow()
  })

  it('check reports the current status without a login running', async () => {
    const { si, setStatus } = setup()
    expect(await si.check()).toEqual({ step: 'idle' })
    setStatus(IN('pro'))
    expect(await si.check()).toEqual({ step: 'signed-in', email: 'a@b.c' })
    setStatus(IN('free'))
    expect(await si.check()).toEqual({ step: 'free-plan' })
  })

  it('check reports a login still waiting, with its address, so a reloaded window keeps it', async () => {
    const { si, children } = setup()
    si.start()
    expect(await si.check()).toEqual({ step: 'waiting', since: 1_000_000 })
    expect(si.address()).toBeUndefined()
    children[0].stdout.emit('data', 'Open https://claude.ai/oauth/x?code=1 to sign in\n')
    expect(await si.check()).toEqual({
      step: 'waiting',
      since: 1_000_000,
      url: 'https://claude.ai/oauth/x?code=1'
    })
    expect(si.address()).toBe('https://claude.ai/oauth/x?code=1')
    si.cancel()
    expect(await si.check()).toEqual({ step: 'idle' })
    expect(si.address()).toBeUndefined()
  })
})

describe('claudeEnv', () => {
  it('never carries ANTHROPIC_API_KEY', () => {
    const e = claudeEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'k' } as NodeJS.ProcessEnv)
    expect(e.ANTHROPIC_API_KEY).toBeUndefined()
    expect(e.PATH).toBe('/bin')
  })
  it('adds CLAUDE_CONFIG_DIR only when given', () => {
    expect(claudeEnv({ PATH: '/bin' }).CLAUDE_CONFIG_DIR).toBeUndefined()
    expect(claudeEnv({ PATH: '/bin' }, '/cfg').CLAUDE_CONFIG_DIR).toBe('/cfg')
  })
})
