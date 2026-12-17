import { describe, expect, it, vi } from 'vitest'
import { AgentSdkBackend, TURN_OVER } from '../../src/main/engine/agent-sdk-backend'
import { failureText, type TurnRequest } from '../../src/main/engine/model-backend'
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

describe('AgentSdkBackend: a run that used up its rounds (review 2026-12-17)', () => {
  it('says so in a sentence instead of showing error_max_turns', async () => {
    const registry = { spawn: vi.fn(() => child), stopped: vi.fn(() => false) }
    const query = fakeQuery(async function* () {
      yield { type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 'sdk1' }
    })
    const backend = new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', registry, query })
    const e = await backend.runTurn(req()).catch((x: unknown) => x)
    expect(e).toMatchObject({ code: 'other', message: 'error_max_turns' })
    expect(failureText(e).text).toBe(
      'The tutor took too many steps without finishing its reply, so the run was stopped. Press Retry to try again.'
    )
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
      // A new conversation: what its first call read (instructions, tools, first message).
      baseTokens: 1110,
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

describe('AgentSdkBackend: output tokens', () => {
  it("takes each reply's output count from its final message_delta", async () => {
    const registry = { spawn: vi.fn(() => child), stopped: vi.fn(() => false) }
    const usage = {
      input_tokens: 2,
      output_tokens: 3,
      cache_read_input_tokens: 15000,
      cache_creation_input_tokens: 800
    }
    const query = fakeQuery(async function* () {
      yield { type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } }
      yield { type: 'assistant', message: { id: 'm1', content: [], usage } }
      yield {
        type: 'stream_event',
        event: { type: 'message_delta', delta: {}, usage: { output_tokens: 4200 } }
      }
      yield { type: 'result', subtype: 'success', is_error: false, session_id: 's1' }
    })
    const backend = new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', registry, query })
    const r = await backend.runTurn(req())
    expect(r.usage).toEqual({ input: 2, cacheRead: 15000, cacheWrite: 800, output: 4200 })
  })
})

describe('AgentSdkBackend: the words of a check as they stream in (token fix round 2)', () => {
  it('passes on the words of a check while its input streams, and nothing of other tools', async () => {
    const registry = { spawn: vi.fn(() => child), stopped: vi.fn(() => false) }
    const block = (index: number, name: string): unknown => ({
      type: 'stream_event',
      event: { type: 'content_block_start', index, content_block: { type: 'tool_use', name } }
    })
    const piece = (index: number, partial_json: string): unknown => ({
      type: 'stream_event',
      event: {
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json }
      }
    })
    const query = fakeQuery(async function* () {
      yield { type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } }
      yield block(0, 'mcp__lc__set_current_node')
      yield piece(0, '{"id":"n2","words":"no"}')
      yield block(1, 'mcp__lc__ask_check')
      yield piece(1, '{"words":"Right: ')
      yield piece(1, 'the slope')
      yield piece(1, ' is 4.","kind":"math"')
      yield piece(1, ',"prompt":"x?"}')
      yield { type: 'result', subtype: 'success', is_error: false, session_id: 's1' }
    })
    const onWords = vi.fn()
    const backend = new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', registry, query })
    await backend.runTurn(req({ onWords }))
    expect(onWords.mock.calls).toEqual([
      ['Right: '],
      ['Right: the slope'],
      ['Right: the slope is 4.']
    ])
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

describe('AgentSdkBackend: ending the turn after a learner-facing tool (token fix)', () => {
  type Hook = (input: unknown, id: string, o: { signal: AbortSignal }) => Promise<unknown>
  type Opts = {
    hooks?: { PostToolUse?: { hooks: Hook[] }[] }
    mcpServers?: Record<
      string,
      { instance: { _registeredTools: Record<string, { handler: (a: unknown) => unknown }> } }
    >
  }
  /**
   * A stand-in for Claude Code: calls one lesson tool the way the CLI would, runs the PostToolUse
   * hooks on it, and goes on to a second model call only when no hook stopped the run.
   */
  const cli = (toolName: string, args: unknown, seen: { calls: number; stop?: unknown }): never =>
    vi.fn((q: { options: Opts }) =>
      (async function* () {
        seen.calls++
        const server = q.options.mcpServers!.lc.instance
        await server._registeredTools[toolName].handler(args)
        const signal = new AbortController().signal
        for (const m of q.options.hooks?.PostToolUse ?? [])
          for (const h of m.hooks) {
            const out = (await h({ hook_event_name: 'PostToolUse' }, 'tu1', { signal })) as {
              continue?: boolean
            }
            if (out.continue === false) seen.stop = out
          }
        if (!seen.stop) seen.calls++
        yield { type: 'result', subtype: 'success', is_error: false, session_id: 'sdk9' }
      })()
    ) as never

  const lessonReq = (result: { text: string; endTurn?: boolean; isError?: boolean }): TurnRequest =>
    req({ toolless: false, onToolCall: async () => result })
  const check = { kind: 'choice', prompt: 'Q?', options: ['a', 'b'], correctIndex: 0 }

  it('stops right after a tool that ends the turn: one model call, and a normal success', async () => {
    const seen = { calls: 0 } as { calls: number; stop?: unknown }
    const backend = new AgentSdkBackend({
      cwd: '/tmp',
      appVersion: '0',
      query: cli('ask_check', check, seen)
    })
    const r = await backend.runTurn(lessonReq({ text: 'Check shown.', endTurn: true }))
    expect(r.sessionId).toBe('sdk9')
    expect(seen.calls).toBe(1)
    expect(seen.stop).toEqual({ continue: false, stopReason: TURN_OVER })
  })

  it('lets the tutor go on after an ordinary tool, or after a refused one', async () => {
    for (const result of [
      { text: 'Plan saved.' },
      { text: 'A check is still waiting.', isError: true, endTurn: true }
    ]) {
      const seen = { calls: 0 } as { calls: number; stop?: unknown }
      const backend = new AgentSdkBackend({
        cwd: '/tmp',
        appVersion: '0',
        query: cli('ask_check', check, seen)
      })
      await backend.runTurn(lessonReq(result))
      expect(seen.stop).toBeUndefined()
      expect(seen.calls).toBe(2)
    }
  })

  it('the stop note is short and neutral, so the next turn reads nothing like a fault', () => {
    expect(TURN_OVER.length).toBeLessThan(80)
    expect(TURN_OVER).not.toMatch(/error|fail|interrupt|abort/i)
  })

  it('a toolless run gets no tools server and no hooks', async () => {
    const seen: Opts[] = []
    const q = vi.fn((a: { options: Opts }) => {
      seen.push(a.options)
      return (async function* () {
        yield { type: 'result', subtype: 'success', is_error: false, session_id: 's' }
      })()
    }) as never
    await new AgentSdkBackend({ cwd: '/tmp', appVersion: '0', query: q }).runTurn(req())
    expect(seen[0].mcpServers).toBeUndefined()
    expect(seen[0].hooks).toBeUndefined()
  })
})
