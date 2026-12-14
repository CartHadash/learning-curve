import { describe, expect, it, vi } from 'vitest'
import {
  claudeStatus,
  findClaude,
  locateClaude,
  loginShellClaude,
  parseClaudeVersion,
  signInClaude,
  type RunFn
} from '../../src/main/ai/claude-status'

const NOW = new Date('2026-11-17T12:00:00Z')

/** A fake `run` that answers `claude auth status` with the given JSON. */
const statusRun =
  (json: object): RunFn =>
  async (_file, args) => {
    if (args[0] === 'auth') return { stdout: JSON.stringify(json) }
    return { stdout: '2.1.325 (Claude Code)' }
  }

describe('claudeStatus', () => {
  it('reports not installed when no claude executable is found', async () => {
    const s = await claudeStatus({ locate: () => null, run: statusRun({}), now: NOW })
    expect(s).toEqual({ installed: false, loggedIn: false, expiresInDays: null })
  })

  it('reports signed out', async () => {
    const s = await claudeStatus({
      locate: () => '/x/claude',
      run: statusRun({ loggedIn: false }),
      now: NOW
    })
    expect(s.installed).toBe(true)
    expect(s.loggedIn).toBe(false)
  })

  it('reports the plan and days until the login expires, rounding down', async () => {
    const run = statusRun({
      loggedIn: true,
      subscriptionType: 'pro',
      loginExpiresAt: '2026-11-20T18:00:00Z',
      email: 'someone@example.com'
    })
    const s = await claudeStatus({ locate: () => '/x/claude', run, now: NOW })
    // The email is kept for the sign-in page; the claude:status handler strips it for the banner.
    expect(s).toEqual({
      installed: true,
      loggedIn: true,
      plan: 'pro',
      email: 'someone@example.com',
      expiresInDays: 3,
      version: '2.1.325'
    })
  })

  it('treats a failing or garbled status command as signed out, not a crash', async () => {
    const failing: RunFn = async () => {
      throw new Error('boom')
    }
    const s = await claudeStatus({ locate: () => '/x/claude', run: failing, now: NOW })
    expect(s).toEqual({ installed: true, loggedIn: false, expiresInDays: null })
  })
})

describe('findClaude', () => {
  it('checks the usual install places in order', () => {
    const order: string[] = []
    findClaude({
      home: '/Users/t',
      exists: (p) => {
        order.push(p)
        return false
      }
    })
    expect(order).toEqual([
      '/Users/t/.local/bin/claude',
      '/Users/t/.claude/local/claude',
      '/opt/homebrew/bin/claude',
      '/usr/local/bin/claude'
    ])
  })

  it('prefers the first existing candidate', () => {
    const exists = (p: string): boolean =>
      p === '/Users/t/.local/bin/claude' || p === '/opt/homebrew/bin/claude'
    expect(findClaude({ home: '/Users/t', exists })).toBe('/Users/t/.local/bin/claude')
  })

  it('returns null when nothing exists', () => {
    expect(findClaude({ home: '/Users/t', exists: () => false })).toBeNull()
  })
})

describe('locateClaude', () => {
  it('asks the login shell only when no usual place has it', async () => {
    const shell = vi.fn(async () => '/Users/t/.npm-global/bin/claude')
    expect(await locateClaude({ find: () => '/opt/homebrew/bin/claude', shell })).toBe(
      '/opt/homebrew/bin/claude'
    )
    expect(shell).not.toHaveBeenCalled()
    expect(await locateClaude({ find: () => null, shell })).toBe('/Users/t/.npm-global/bin/claude')
    expect(await locateClaude({ find: () => null, shell: async () => null })).toBeNull()
  })

  it("reads the login shell's answer: one existing absolute path, else nothing", async () => {
    const exists = (p: string): boolean => p === '/Users/t/bin/claude'
    const answer = (stdout: string) => async () => ({ stdout })
    expect(await loginShellClaude({ run: answer('/Users/t/bin/claude\n'), exists })).toBe(
      '/Users/t/bin/claude'
    )
    expect(await loginShellClaude({ run: answer('claude: aliased to x\n'), exists })).toBeNull()
    expect(await loginShellClaude({ run: answer('/Users/t/gone/claude\n'), exists })).toBeNull()
    const failing = async (): Promise<{ stdout: string }> => {
      throw new Error('timed out')
    }
    expect(await loginShellClaude({ run: failing, exists })).toBeNull()
  })

  it('asks zsh as a login shell, with a time limit', async () => {
    const run = vi.fn(async () => ({ stdout: '' }))
    await loginShellClaude({ run, exists: () => true })
    expect(run).toHaveBeenCalledWith('/bin/zsh', ['-lc', 'command -v claude'], expect.any(Number))
  })
})

describe('parseClaudeVersion', () => {
  it('reads the number from claude --version', () => {
    expect(parseClaudeVersion('2.1.319 (Claude Code)\n')).toBe('2.1.319')
    expect(parseClaudeVersion('nonsense')).toBeNull()
  })
})

describe('claudeStatus: exit codes, version and environment', () => {
  const failing =
    (json: object): RunFn =>
    async () => {
      throw Object.assign(new Error('exit 1'), { code: 1, stdout: JSON.stringify(json) })
    }

  it('reads signed-out JSON from a run that exits 1', async () => {
    const s = await claudeStatus({
      locate: () => '/x/claude',
      run: failing({ loggedIn: false, authMethod: 'none' }),
      now: NOW
    })
    expect(s).toEqual({ installed: true, loggedIn: false, expiresInDays: null })
  })

  it('trusts loggedIn:true JSON even when the run exits 1', async () => {
    const s = await claudeStatus({
      locate: () => '/x/claude',
      run: failing({ loggedIn: true, subscriptionType: 'pro', email: 'a@b.c' }),
      now: NOW
    })
    expect(s.loggedIn).toBe(true)
    expect(s.plan).toBe('pro')
    expect(s.email).toBe('a@b.c')
  })

  it('reads as signed out when a failed run has no JSON', async () => {
    const run: RunFn = async () => {
      throw Object.assign(new Error('boom'), { stdout: 'not json' })
    }
    const s = await claudeStatus({ locate: () => '/x/claude', run, now: NOW })
    expect(s).toEqual({ installed: true, loggedIn: false, expiresInDays: null })
  })

  it('reports the version of the claude it found, asking --version and never a model', async () => {
    const calls: string[][] = []
    const run: RunFn = async (_file, args) => {
      calls.push(args)
      return args[0] === '--version'
        ? { stdout: '2.1.319 (Claude Code)\n' }
        : { stdout: '{"loggedIn":true}' }
    }
    const s = await claudeStatus({ locate: () => '/v/claude', run, now: NOW })
    expect(s.version).toBe('2.1.319')
    expect(calls).toEqual([['auth', 'status'], ['--version']])
  })

  it('no run ever carries ANTHROPIC_API_KEY, and the config dir is passed on', async () => {
    let seen: NodeJS.ProcessEnv | undefined
    const run: RunFn = async (_f, _a, env) => {
      seen = env
      return { stdout: '{"loggedIn":true}' }
    }
    await claudeStatus({
      locate: () => '/x/claude',
      run,
      now: NOW,
      env: { PATH: '/bin', ANTHROPIC_API_KEY: 'k' } as NodeJS.ProcessEnv,
      configDir: '/cfg'
    })
    expect(seen?.ANTHROPIC_API_KEY).toBeUndefined()
    expect(seen?.CLAUDE_CONFIG_DIR).toBe('/cfg')
  })
})

describe('signInClaude', () => {
  it('signs in with the claude installed on the Mac, the one lessons run', () => {
    expect(signInClaude({ find: () => '/i/claude' })).toBe('/i/claude')
    expect(signInClaude({ find: () => null })).toBeNull()
  })
})
