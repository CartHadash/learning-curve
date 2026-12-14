import { describe, expect, it, vi } from 'vitest'
import { AgentSdkBackend } from '../../src/main/engine/agent-sdk-backend'
import type { TurnRequest } from '../../src/main/engine/model-backend'
import type { Job } from '../../src/core/processes/claude-processes'

const job: Job = { kind: 'paper-write', label: 'writing a paper' }
const req = (over: Partial<TurnRequest> = {}): TurnRequest => ({
  systemPrompt: 'S',
  text: 'T',
  images: [],
  resumeId: null,
  model: 'haiku',
  toolless: true,
  job,
  onText: () => undefined,
  onToolCall: async () => ({ text: '' }),
  ...over
})
const child = { pid: 1 } as never

/** A stand-in for the SDK's query(): calls the spawn hook like the SDK would, then answers. */
const fakeQuery = (after: () => AsyncGenerator<unknown>): never =>
  vi.fn((args: { options: { spawnClaudeCodeProcess?: (o: unknown) => unknown } }) => {
    args.options.spawnClaudeCodeProcess?.({
      command: '/x/claude',
      args: ['--print'],
      env: {},
      signal: new AbortController().signal
    })
    return after()
  }) as never

describe('AgentSdkBackend and the process registry', () => {
  it("asks the registry to start Claude, with the caller's job", async () => {
    const registry = { spawn: vi.fn(() => child), stopped: vi.fn(() => false) }
    const query = fakeQuery(async function* () {
      yield { type: 'result', subtype: 'success', is_error: false, session_id: 'sdk1' }
    })
    const backend = new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', registry, query })
    await expect(backend.runTurn(req())).resolves.toEqual({ sessionId: 'sdk1' })
    expect(registry.spawn).toHaveBeenCalledWith(
      job,
      expect.objectContaining({ command: '/x/claude' })
    )
  })

  it('a process the registry stopped fails as stopped, not as a crash', async () => {
    const registry = { spawn: vi.fn(() => child), stopped: vi.fn(() => true) }
    // eslint-disable-next-line require-yield
    const query = fakeQuery(async function* () {
      throw new Error('Claude Code process terminated by signal SIGTERM')
    })
    const backend = new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', registry, query })
    await expect(backend.runTurn(req())).rejects.toMatchObject({ code: 'stopped' })
  })

  it("reads the reason from Claude's error output, so a lost session is still recognised", async () => {
    const registry = {
      spawn: vi.fn(() => child),
      stopped: vi.fn(() => false),
      stderrTail: vi.fn(() => 'Error: No conversation found with session ID: abc')
    }
    // eslint-disable-next-line require-yield
    const query = fakeQuery(async function* () {
      throw new Error('Claude Code process exited with code 1')
    })
    const backend = new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', registry, query })
    await expect(backend.runTurn(req({ resumeId: 'abc' }))).rejects.toMatchObject({
      code: 'resume-failed'
    })
  })
})

describe('AgentSdkBackend and the Claude Code on his Mac', () => {
  const success = (): never =>
    fakeQuery(async function* () {
      yield { type: 'result', subtype: 'success', is_error: false, session_id: 'sdk1' }
    })

  it('runs the claude it found on the Mac, never a copy of its own', async () => {
    const query = success() as unknown as ReturnType<typeof vi.fn>
    const backend = new AgentSdkBackend({
      cwd: '/tmp',
      appVersion: '0',
      query: query as never,
      claudePath: async () => '/Users/sam/.local/bin/claude'
    })
    await backend.runTurn(req())
    expect(query.mock.calls[0][0].options).toMatchObject({
      pathToClaudeCodeExecutable: '/Users/sam/.local/bin/claude',
      mcpServersDelivery: 'argv'
    })
  })

  it('without Claude Code it stops before starting, saying how to install it', async () => {
    const query = success() as unknown as ReturnType<typeof vi.fn>
    const backend = new AgentSdkBackend({
      cwd: '/tmp',
      appVersion: '0',
      query: query as never,
      claudePath: async () => null
    })
    const err = await backend.runTurn(req()).catch((e: unknown) => e)
    expect(err).toMatchObject({ code: 'other' })
    expect((err as { shown?: string }).shown).toContain(
      'curl -fsSL https://claude.ai/install.sh | bash'
    )
    expect(query).not.toHaveBeenCalled()
  })
})

describe('AgentSdkBackend: usage and context', () => {
  it('reports plan usage and returns how full the context was after the last reply', async () => {
    const registry = { spawn: vi.fn(() => child), stopped: vi.fn(() => false) }
    const onRateLimit = vi.fn()
    const query = fakeQuery(async function* () {
      yield {
        type: 'rate_limit_event',
        rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.3 }
      }
      yield {
        type: 'assistant',
        message: {
          content: [],
          usage: {
            input_tokens: 10,
            output_tokens: 5,
            cache_read_input_tokens: 1000,
            cache_creation_input_tokens: 100
          }
        }
      }
      yield {
        type: 'assistant',
        message: {
          content: [],
          usage: {
            input_tokens: 20,
            output_tokens: 40,
            cache_read_input_tokens: 1100,
            cache_creation_input_tokens: 0
          }
        }
      }
      yield {
        type: 'result',
        subtype: 'success',
        is_error: false,
        session_id: 'sdk1',
        modelUsage: { 'claude-sonnet': { contextWindow: 200000 } }
      }
    })
    const backend = new AgentSdkBackend({
      cwd: '/tmp',
      appVersion: '0',
      registry,
      query,
      onRateLimit
    })
    await expect(backend.runTurn(req())).resolves.toEqual({
      sessionId: 'sdk1',
      contextTokens: 1160,
      contextWindow: 200000,
      usage: { input: 20, cacheRead: 1100, cacheWrite: 0, output: 40 }
    })
    expect(onRateLimit).toHaveBeenCalledWith({
      status: 'allowed',
      window: 'five_hour',
      percent: 30
    })
  })
})

describe('AgentSdkBackend: the key typed into Settings', () => {
  /** A stand-in query() that keeps the options it was given. */
  type Seen = { env?: Record<string, string | undefined> }
  const capturing = (): { q: never; seen: Seen[] } => {
    const seen: Seen[] = []
    const q = vi.fn((args: { options: { env?: Record<string, string | undefined> } }) => {
      seen.push(args.options)
      return (async function* () {
        yield { type: 'result', subtype: 'success', is_error: false, session_id: 'sdk1' }
      })()
    }) as never
    return { q, seen }
  }

  it('passes the typed key to Claude Code', async () => {
    const { q, seen } = capturing()
    const backend = new AgentSdkBackend({
      cwd: '/tmp',
      appVersion: '0',
      query: q,
      apiKey: () => 'sk-test-typed'
    })
    await backend.runTurn(req())
    expect(seen[0].env?.ANTHROPIC_API_KEY).toBe('sk-test-typed')
  })

  it('a key backend with no saved key fails as a refused key, never running on the login', async () => {
    const { q } = capturing()
    const backend = new AgentSdkBackend({
      cwd: '/tmp',
      appVersion: '0',
      query: q,
      apiKey: () => null
    })
    await expect(backend.runTurn(req())).rejects.toMatchObject({
      name: 'BackendError',
      code: 'key-refused',
      shown: 'No API key is saved for Anthropic. Add one in Settings › AI model.'
    })
    expect(q).not.toHaveBeenCalled()
  })

  it('without a typed key, an inherited ANTHROPIC_API_KEY never reaches Claude Code', async () => {
    const before = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'sk-test-inherited'
    try {
      const { q, seen } = capturing()
      const backend = new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', query: q })
      await backend.runTurn(req())
      expect(seen[0].env).toBeDefined()
      expect(seen[0].env && 'ANTHROPIC_API_KEY' in seen[0].env).toBe(false)
    } finally {
      if (before === undefined) delete process.env.ANTHROPIC_API_KEY
      else process.env.ANTHROPIC_API_KEY = before
    }
  })
})
