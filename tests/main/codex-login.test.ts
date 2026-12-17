import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodexAuth, CodexStatusTimeout, codexLoginStatus } from '../../src/main/ai/codex-login'
import type { CodexLogin } from '../../src/core/ai/codex-events'

const ENV = { PATH: '/bin', HOME: '/Users/u', CODEX_HOME: '/data/codex' }

function deps(
  run: (file: string, args: string[], env: Record<string, string>) => Promise<string>
): {
  codex: () => string | null
  env: () => Record<string, string>
  run: typeof run
} {
  return { codex: () => '/x/codex', env: () => ENV, run }
}

afterEach(() => vi.restoreAllMocks())

describe('codexLoginStatus', () => {
  it('runs `codex login status` with the given environment', async () => {
    const run = vi.fn(async () => 'Logged in using ChatGPT\n')
    expect(await codexLoginStatus(deps(run))).toBe('chatgpt')
    expect(run).toHaveBeenCalledWith('/x/codex', ['login', 'status'], ENV)
  })

  it('a program that is not there is missing', async () => {
    const run = vi.fn(async () => {
      throw Object.assign(new Error('spawn'), { code: 'ENOENT' })
    })
    expect(await codexLoginStatus(deps(run))).toBe('missing')
  })

  it('a program that cannot be run is missing', async () => {
    const run = vi.fn(async () => {
      throw Object.assign(new Error('spawn'), { code: 'EACCES' })
    })
    expect(await codexLoginStatus(deps(run))).toBe('missing')
  })

  it('no program at all is missing and runs nothing', async () => {
    const run = vi.fn(async () => 'Logged in using ChatGPT')
    expect(await codexLoginStatus({ ...deps(run), codex: () => null })).toBe('missing')
    expect(run).not.toHaveBeenCalled()
  })

  it('reads the text of a non-zero exit', async () => {
    const run = vi.fn(async () => {
      throw Object.assign(new Error('Command failed'), {
        code: 1,
        stdout: '',
        stderr: 'Not logged in'
      })
    })
    expect(await codexLoginStatus(deps(run))).toBe('signed-out')
  })

  it('reads stderr as well as stdout', async () => {
    const run = vi.fn(async () => {
      throw Object.assign(new Error('Command failed'), {
        code: 1,
        stdout: '',
        stderr: 'Logged in using ChatGPT\n'
      })
    })
    expect(await codexLoginStatus(deps(run))).toBe('chatgpt')
  })

  it('a look that took too long is no answer, not signed out (review 2026-12-17)', async () => {
    const run = vi.fn(async () => {
      throw Object.assign(new Error('timed out'), { killed: true, signal: 'SIGTERM' })
    })
    await expect(codexLoginStatus(deps(run))).rejects.toBeInstanceOf(CodexStatusTimeout)
  })

  it('an environment that cannot be built reads as signed out', async () => {
    const run = vi.fn(async () => 'Logged in using ChatGPT')
    const env = (): Record<string, string> => {
      throw new Error('mkdir failed')
    }
    expect(await codexLoginStatus({ ...deps(run), env })).toBe('signed-out')
    expect(run).not.toHaveBeenCalled()
  })

  it('an API-key sign-in is reported without its text reaching the console', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined)
    )
    const run = vi.fn(async () => 'Logged in using an API key - sk-proj-***ABCD\n')
    expect(await codexLoginStatus(deps(run))).toBe('api-key')
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })
})

describe('CodexAuth', () => {
  it('knows nothing before a check, then keeps the answer', async () => {
    const auth = new CodexAuth({ status: async () => 'signed-out', onChange: () => undefined })
    expect(auth.last()).toBeNull()
    expect(await auth.check()).toBe('signed-out')
    expect(auth.last()).toBe('signed-out')
  })

  it('tells of a change once, and again when it changes back', async () => {
    let now: CodexLogin = 'signed-out'
    const onChange = vi.fn()
    const auth = new CodexAuth({ status: async () => now, onChange })
    await auth.check()
    await auth.check()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith('signed-out')
    now = 'chatgpt'
    await auth.check()
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith('chatgpt')
    expect(auth.last()).toBe('chatgpt')
  })

  it('a look that timed out lets a run go ahead and keeps the last answer for Settings', async () => {
    let slow = false
    const onChange = vi.fn()
    const auth = new CodexAuth({
      status: async () => {
        if (slow) throw new CodexStatusTimeout()
        return 'chatgpt'
      },
      onChange
    })
    expect(await auth.forRun()).toBe('chatgpt')
    slow = true
    expect(await auth.forRun()).toBeNull()
    expect(await auth.check()).toBe('chatgpt')
    expect(auth.last()).toBe('chatgpt')
    expect(onChange).toHaveBeenCalledTimes(1)
    // With no earlier answer, Settings still reads it as signed out.
    const fresh = new CodexAuth({
      status: async () => {
        throw new CodexStatusTimeout()
      },
      onChange: () => undefined
    })
    expect(await fresh.check()).toBe('signed-out')
  })
})
