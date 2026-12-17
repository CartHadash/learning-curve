// The Codex backend with a fake Codex object only: no codex program runs, no ~/.codex is read,
// and the keys in the environment are fake sk-test values.
import { statSync } from 'node:fs'
import { withOtherModelsNote } from '../../src/core/ai/other-models-note'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  CodexBackend,
  type CodexDeps,
  type CodexInput,
  type CodexLike,
  type CodexThreadLike
} from '../../src/main/engine/codex-backend'
import { LOCKDOWN, THREAD_LOCKDOWN } from '../../src/core/ai/codex-config'
import { LESSON_TOOLS } from '../../src/core/engine/tool-schemas'
import type { CodexEvent, CodexLogin } from '../../src/core/ai/codex-events'
import type { TierModels } from '../../src/core/ai/providers'
import { BackendError, type TurnRequest } from '../../src/main/engine/model-backend'
import type { Job } from '../../src/core/processes/claude-processes'
import { providerVars } from '../../src/core/ai/provider-errors'
import { tMain } from '../../src/main/language/i18n'

const DIR = '/tmp/lc-codex-test'
const USER_DATA = '/Users/learner/Library/Application Support/Learning Curve'
const BLANK: TierModels = { quick: '', standard: '', careful: '' }
const job: Job = { kind: 'lesson', label: 'the lesson “Planes”', sessionId: 'l-1' }

type Events = CodexEvent[] | ((signal: AbortSignal) => AsyncIterable<CodexEvent>)

const done: CodexEvent[] = [
  { type: 'thread.started', thread_id: 't-1' },
  { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'Hello' } },
  { type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 2 } }
]

async function* play(events: CodexEvent[]): AsyncGenerator<CodexEvent> {
  for (const ev of events) yield ev
}

/** Yields `first`, then waits like a live run until its signal aborts, then fails as the SDK does. */
const thenHang =
  (first: CodexEvent[]) =>
  (signal: AbortSignal): AsyncIterable<CodexEvent> =>
    (async function* () {
      for (const ev of first) yield ev
      await new Promise<void>((_resolve, reject) => {
        if (signal.aborted) reject(new Error('aborted'))
        signal.addEventListener('abort', () => reject(new Error('Codex Exec exited with SIGTERM')))
      })
    })()

function req(over: Partial<TurnRequest> = {}): TurnRequest & { written: string[] } {
  const written: string[] = []
  return {
    systemPrompt: 'You are a teacher.',
    text: 'T',
    images: [],
    resumeId: null,
    model: 'sonnet',
    job,
    onText: (d: string) => written.push(d),
    onToolCall: async () => ({ text: 'ok' }),
    ...over,
    written
  }
}

interface Rig {
  backend: CodexBackend
  deps: CodexDeps
  created: Array<{
    codexPathOverride?: string
    env: Record<string, string>
    config: Record<string, unknown>
  }>
  threads: Array<{ how: 'start' | 'resume'; id?: string; opts: Record<string, unknown> }>
  inputs: CodexInput[]
  signals: AbortSignal[]
  close: ReturnType<typeof vi.fn>
  startServer: ReturnType<typeof vi.fn>
  makeDir: ReturnType<typeof vi.fn>
  removeDir: ReturnType<typeof vi.fn>
  create: ReturnType<typeof vi.fn>
  track: ReturnType<typeof vi.fn>
  finished: ReturnType<typeof vi.fn>
  stops: Array<() => void>
}

function rig(
  o: {
    events?: Events
    /** null: the sign-in look timed out. */
    status?: CodexLogin | null
    readConfig?: () => string | null
    runThrows?: Error
    serverFails?: boolean
    makeDir?: () => Promise<string>
    threadId?: string | null
  } = {}
): Rig {
  const created: Rig['created'] = []
  const threads: Rig['threads'] = []
  const inputs: CodexInput[] = []
  const signals: AbortSignal[] = []
  const thread = (id: string | null): CodexThreadLike => ({
    id,
    runStreamed: async (input, opts) => {
      inputs.push(input)
      signals.push(opts.signal)
      if (o.runThrows) throw o.runThrows
      const events = o.events ?? done
      return { events: typeof events === 'function' ? events(opts.signal) : play(events) }
    }
  })
  const codex: CodexLike = {
    startThread: (opts) => {
      threads.push({ how: 'start', opts })
      return thread(o.threadId === undefined ? null : o.threadId)
    },
    resumeThread: (id, opts) => {
      threads.push({ how: 'resume', id, opts })
      return thread(id)
    }
  }
  const create = vi.fn((opts: Rig['created'][number]) => {
    created.push(opts)
    return codex
  })
  const close = vi.fn(async () => undefined)
  const startServer = vi.fn(async () => {
    if (o.serverFails) throw new Error('listen EADDRINUSE 127.0.0.1')
    return { url: 'http://127.0.0.1:9/mcp', token: 'tok', close }
  })
  const makeDir = vi.fn(o.makeDir ?? (async () => DIR))
  const removeDir = vi.fn(async () => undefined)
  const finished = vi.fn()
  const stops: Array<() => void> = []
  const track = vi.fn((_job: Job, stop: () => void) => {
    stops.push(stop)
    return finished
  })
  const deps: CodexDeps = {
    status: vi.fn(async () => (o.status === undefined ? 'chatgpt' : o.status)),
    codexPath: () => '/Applications/Learning Curve.app/codex',
    baseEnv: () => ({
      PATH: '/usr/bin:/bin',
      HOME: '/Users/learner',
      OPENAI_API_KEY: 'sk-test-openai-123456',
      CODEX_API_KEY: 'sk-test-codex-123456',
      SHELL: '/bin/zsh'
    }),
    home: () => '/Users/learner',
    userData: () => USER_DATA,
    readConfig: o.readConfig ?? (() => null),
    jobs: { track },
    create,
    startServer: startServer as unknown as CodexDeps['startServer'],
    makeDir,
    removeDir,
    // A made-up data folder: nothing is created on this Mac.
    makeHome: vi.fn(async () => undefined)
  }
  return {
    backend: new CodexBackend(deps),
    deps,
    created,
    threads,
    inputs,
    signals,
    close,
    startServer,
    makeDir,
    removeDir,
    create,
    track,
    finished,
    stops
  }
}

const failure = async (p: Promise<unknown>): Promise<BackendError> => {
  const e = await p.then(
    () => null,
    (x: unknown) => x
  )
  expect(e).toBeInstanceOf(BackendError)
  return e as BackendError
}

const FORBIDDEN = "Codex tried to use a tool Learning Curve doesn't allow, so the run was stopped."
const CHATGPT = providerVars('chatgpt-sub', tMain)

/** Yields `first`, then fails the way the SDK does when the codex program exits with an error. */
const thenExit = (first: CodexEvent[], message: string) => (): AsyncIterable<CodexEvent> =>
  (async function* () {
    for (const ev of first) yield ev
    throw new Error(message)
  })()

describe('CodexBackend: the thread it starts', () => {
  it('starts a locked-down thread', async () => {
    const r = rig()
    await r.backend.run(BLANK, req({ effort: 'high' }))
    expect(r.threads).toEqual([
      {
        how: 'start',
        opts: { ...THREAD_LOCKDOWN, workingDirectory: DIR, modelReasoningEffort: 'high' }
      }
    ])
    expect('model' in r.threads[0].opts).toBe(false)

    const named = rig()
    await named.backend.run({ ...BLANK, standard: 'gpt-6.2-sol' }, req({ model: 'sonnet' }))
    expect(named.threads[0].opts).toEqual({
      ...THREAD_LOCKDOWN,
      workingDirectory: DIR,
      model: 'gpt-6.2-sol'
    })
  })

  it('leaves out an effort Codex would not know', async () => {
    const r = rig()
    await r.backend.run(BLANK, req({ effort: 'enormous' }))
    expect('modelReasoningEffort' in r.threads[0].opts).toBe(false)
  })

  it('builds the environment from scratch', async () => {
    const r = rig()
    await r.backend.run(BLANK, req())
    expect(r.created).toHaveLength(1)
    expect(r.created[0].env).toEqual({
      PATH: '/usr/bin:/bin',
      HOME: '/Users/learner',
      CODEX_HOME: `${USER_DATA}/codex`,
      LEARNING_CURVE_MCP_TOKEN: 'tok'
    })
    expect(r.created[0].codexPathOverride).toBe('/Applications/Learning Curve.app/codex')
    expect(JSON.stringify(r.created[0])).not.toContain('apiKey')
    expect(JSON.stringify(r.created[0])).not.toContain('sk-test')
  })

  it("makes Codex's own folder, private to him, before Codex is started", async () => {
    const userData = await mkdtemp(join(tmpdir(), 'lc-codex-home-'))
    try {
      const r = rig()
      const seen: Array<{ exists: boolean; mode: number }> = []
      r.deps.userData = () => userData
      // The real folder maker, on a throwaway data folder.
      delete r.deps.makeHome
      r.deps.create = (o) => {
        const s = statSync(o.env.CODEX_HOME, { throwIfNoEntry: false })
        seen.push({ exists: s?.isDirectory() ?? false, mode: (s?.mode ?? 0) & 0o777 })
        return (r.create as unknown as (x: typeof o) => CodexLike)(o)
      }
      await new CodexBackend(r.deps).run(BLANK, req())
      expect(seen).toEqual([{ exists: true, mode: 0o700 }])
      expect(r.created[0].env.CODEX_HOME).toBe(join(userData, 'codex'))
    } finally {
      await rm(userData, { recursive: true, force: true })
    }
  })

  it('passes the lockdown and the lesson tools', async () => {
    const r = rig({ readConfig: () => '[mcp_servers.notion]\ncommand = "notion-mcp"' })
    await r.backend.run(BLANK, req())
    const config = r.created[0].config
    expect(config).toMatchObject(LOCKDOWN as Record<string, unknown>)
    expect(config.developer_instructions).toBe(withOtherModelsNote('You are a teacher.'))
    const servers = config.mcp_servers as Record<string, Record<string, unknown>>
    expect(servers.learning).toEqual({
      url: 'http://127.0.0.1:9/mcp',
      bearer_token_env_var: 'LEARNING_CURVE_MCP_TOKEN',
      default_tools_approval_mode: 'approve'
    })
    expect(servers.notion.enabled).toBe(false)
    expect(r.startServer).toHaveBeenCalledTimes(1)
    const given = r.startServer.mock.calls[0][0] as { tools: string[]; onToolCall: unknown }
    expect(given.tools).toEqual(LESSON_TOOLS)
  })

  it('a config that cannot be read still starts the run', async () => {
    const r = rig({
      readConfig: () => {
        throw new Error('EACCES')
      }
    })
    await expect(r.backend.run(BLANK, req())).resolves.toMatchObject({ sessionId: 't-1' })
  })

  it('a toolless run starts no server', async () => {
    const r = rig()
    await r.backend.run(BLANK, req({ toolless: true }))
    expect(r.startServer).not.toHaveBeenCalled()
    const servers = r.created[0].config.mcp_servers as Record<string, unknown> | undefined
    expect(servers?.learning).toBeUndefined()
    expect(r.created[0].env.LEARNING_CURVE_MCP_TOKEN).toBeUndefined()
  })

  it('offers only the tools the request names', async () => {
    const r = rig()
    const q = req({ tools: ['ask_check'] })
    await r.backend.run(BLANK, q)
    const given = r.startServer.mock.calls[0][0] as { tools: string[]; onToolCall: unknown }
    expect(given.tools).toEqual(['ask_check'])
    expect(given.onToolCall).toBe(q.onToolCall)
  })
})

describe('CodexBackend: what the run reports', () => {
  it('writes whole messages', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'item.started', item: { id: 'a', type: 'agent_message', text: '' } },
        { type: 'item.updated', item: { id: 'a', type: 'agent_message', text: 'A-part' } },
        { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'A' } },
        { type: 'item.completed', item: { id: 'r', type: 'reasoning', text: 'thinking' } },
        { type: 'item.completed', item: { id: 'b', type: 'agent_message', text: 'B' } },
        { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }
      ]
    })
    const q = req()
    await r.backend.run(BLANK, q)
    expect(q.written).toEqual(['A', '\n\n', 'B'])
  })

  it('reports the thread, the tokens and the model', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'turn.started' },
        {
          type: 'turn.completed',
          usage: { input_tokens: 100, cached_input_tokens: 10, output_tokens: 5 }
        }
      ]
    })
    await expect(r.backend.run(BLANK, req())).resolves.toEqual({
      sessionId: 't-1',
      usage: { input: 90, cacheRead: 10, cacheWrite: 0, output: 5 },
      contextTokens: 105,
      models: ['chatgpt']
    })
    const named = rig()
    const result = await named.backend.run({ ...BLANK, standard: 'gpt-6.2-sol' }, req())
    expect(result.models).toEqual(['gpt-6.2-sol'])
  })

  it('a run that ends without a thread id has no result', async () => {
    const r = rig({ events: [{ type: 'turn.started' }] })
    const e = await failure(r.backend.run(BLANK, req()))
    expect(e.code).toBe('other')
    expect(e.shown).toBe(tMain('main.engine.errors.chatgpt_no_result'))
    expect(e.message).not.toContain('Claude')
    expect(e.shown).not.toContain('Claude')
  })
})

describe('CodexBackend: every failure speaks of ChatGPT, never Claude', () => {
  const started: CodexEvent[] = [{ type: 'thread.started', thread_id: 't-1' }]
  const cases: Array<{ name: string; make: () => Rig; code: string; shown: string }> = [
    {
      name: 'the codex program missing',
      make: () => rig({ runThrows: new Error('spawn /Applications/x/codex ENOENT') }),
      code: 'other',
      shown: tMain('main.engine.errors.chatgpt_missing')
    },
    {
      name: 'the codex program not allowed to run',
      make: () => rig({ runThrows: new Error('spawn /Applications/x/codex EACCES') }),
      code: 'other',
      shown: tMain('main.engine.errors.chatgpt_missing')
    },
    {
      name: 'Codex exiting with an error',
      make: () =>
        rig({ events: thenExit(started, 'Codex Exec exited with code 1: unknown config key') }),
      code: 'other',
      shown: tMain('main.engine.errors.chatgpt_exited', {
        detail: 'Codex Exec exited with code 1: unknown config key'
      })
    },
    {
      name: 'Codex exiting because it is signed out',
      make: () =>
        rig({ events: thenExit(started, 'Codex Exec exited with code 1: 401 Unauthorized') }),
      code: 'signed-out',
      shown: tMain('main.engine.errors.chatgpt_signed_out')
    },
    {
      name: 'Codex exiting on a limit',
      make: () =>
        rig({ events: thenExit(started, 'Codex Exec exited with code 1: usage limit reached') }),
      code: 'quota',
      shown: tMain('main.engine.errors.chatgpt_limit', {
        message: 'Codex Exec exited with code 1: usage limit reached'
      })
    },
    {
      name: 'the network failing',
      make: () => rig({ events: thenExit(started, 'stream error: ECONNRESET') }),
      code: 'network',
      shown: tMain('main.engine.errors.provider_network', CHATGPT)
    },
    {
      name: 'a turn that fails as signed out',
      make: () =>
        rig({
          events: [...started, { type: 'turn.failed', error: { message: '401 Unauthorized' } }]
        }),
      code: 'signed-out',
      shown: tMain('main.engine.errors.chatgpt_signed_out')
    },
    {
      name: 'the lesson tools failing to start',
      make: () => rig({ serverFails: true }),
      code: 'other',
      shown: tMain('main.engine.errors.chatgpt_tools_failed')
    },
    {
      name: 'anything else',
      make: () => rig({ runThrows: new Error('something odd') }),
      code: 'other',
      shown: tMain('main.engine.errors.provider_other', { ...CHATGPT, detail: 'something odd' })
    }
  ]
  it('a long stderr: only its last line, cut at a word, reaches the sentence', async () => {
    const stderr = [
      'Codex Exec exited with code 1: WARN Codex is ignoring 2 unrecognized configuration keys',
      '  2026-12-05T10:00:00Z TRACE codex_core::client sending request',
      '',
      'ERROR: the model gpt-x is not available with this account',
      '   ',
      ''
    ].join('\n')
    const e = await failure(rig({ events: thenExit(started, stderr) }).backend.run(BLANK, req()))
    expect(e.code).toBe('other')
    expect(e.shown).toBe(
      tMain('main.engine.errors.chatgpt_exited', {
        detail: 'ERROR: the model gpt-x is not available with this account'
      })
    )
    expect(e.shown).not.toContain('TRACE')
    expect(e.shown).not.toContain('unrecognized')
    // The whole text stays in the error itself, for debugging.
    expect(e.message).toBe(stderr)

    const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ')
    const long = await failure(
      rig({ runThrows: new Error(`first line\n${words}`) }).backend.run(BLANK, req())
    )
    const detail = /\((.*)\)/.exec(long.shown ?? '')?.[1] ?? ''
    expect(detail.endsWith('…')).toBe(true)
    expect(detail.length).toBeLessThanOrEqual(301)
    expect(detail.length).toBeGreaterThan(250)
    expect(words.startsWith(detail.slice(0, -1))).toBe(true)
    expect(words.charAt(detail.length - 1)).toBe(' ')
    expect(long.shown).not.toContain('first line')
  })

  for (const c of cases) {
    it(c.name, async () => {
      const e = await failure(c.make().backend.run(BLANK, req()))
      expect(e.code).toBe(c.code)
      expect(e.shown).toBe(c.shown)
      expect(e.shown).not.toContain('Claude')
    })
  }
})

describe('CodexBackend: the guard', () => {
  for (const type of ['command_execution', 'file_change', 'web_search']) {
    it(`stops a run that tries a forbidden tool (${type})`, async () => {
      const r = rig({
        events: [
          { type: 'thread.started', thread_id: 't-1' },
          { type: 'item.started', item: { id: 'x', type } },
          { type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'late' } },
          { type: 'turn.completed', usage: {} }
        ]
      })
      const q = req()
      const e = await failure(r.backend.run(BLANK, q))
      expect(r.signals[0].aborted).toBe(true)
      expect(e.code).toBe('other')
      expect(e.message).toBe(`codex used ${type}`)
      expect(e.shown).toBe(FORBIDDEN)
      expect(q.written).toEqual([])
    })
  }

  it('a call to one of his own servers stops the run', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'item.started', item: { id: 'x', type: 'mcp_tool_call', server: 'notion' } }
      ]
    })
    const e = await failure(r.backend.run(BLANK, req()))
    expect(r.signals[0].aborted).toBe(true)
    expect(e.code).toBe('other')
    expect(e.shown).toBe(FORBIDDEN)
  })

  it('a call to the lesson tools carries on', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'item.started', item: { id: 'x', type: 'mcp_tool_call', server: 'learning' } },
        { type: 'item.completed', item: { id: 'x', type: 'mcp_tool_call', server: 'learning' } },
        { type: 'turn.completed', usage: {} }
      ]
    })
    await expect(r.backend.run(BLANK, req())).resolves.toMatchObject({ sessionId: 't-1' })
    expect(r.signals[0].aborted).toBe(false)
  })

  it('in a toolless run even a lesson-tools call stops it', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'item.started', item: { id: 'x', type: 'mcp_tool_call', server: 'learning' } }
      ]
    })
    const e = await failure(r.backend.run(BLANK, req({ toolless: true })))
    expect(e.shown).toBe(FORBIDDEN)
  })
})

describe('CodexBackend: failures', () => {
  it("limits read in Codex's own words", async () => {
    const message = "You've hit your usage limit. Try again in 3 hours."
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'turn.failed', error: { message } }
      ]
    })
    const e = await failure(r.backend.run(BLANK, req()))
    expect(e.code).toBe('quota')
    expect(e.shown).toBe(`Your ChatGPT plan's limit: ${message}`)
  })

  it('a top-level error event is read like a failed turn', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'error', message: 'Rate limit reached for requests' }
      ]
    })
    const e = await failure(r.backend.run(BLANK, req()))
    expect(e.code).toBe('quota')
  })

  it('any other failure names ChatGPT and keeps the detail', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'turn.failed', error: { message: 'stream disconnected before completion' } }
      ]
    })
    const e = await failure(r.backend.run(BLANK, req()))
    expect(e.code).toBe('other')
    expect(e.message).toBe('stream disconnected before completion')
    expect(e.shown).toBe(
      'ChatGPT answered with an error (stream disconnected before completion). Press Retry to try again.'
    )
  })

  const login: Array<[CodexLogin, string, string]> = [
    [
      'signed-out',
      'signed-out',
      "ChatGPT isn't connected. Open Settings › AI model, press Connect next to ChatGPT, then press Retry."
    ],
    [
      'api-key',
      'key-refused',
      "Codex on this Mac is signed in with an API key, which Learning Curve doesn't use. Open Settings › AI model and press Connect to sign in with ChatGPT."
    ],
    [
      'missing',
      'other',
      "Codex couldn't be started from inside Learning Curve. Reinstall the app, then press Retry."
    ]
  ]
  it('a sign-in look that timed out does not stop the run (review 2026-12-17)', async () => {
    const r = rig({ status: null })
    await r.backend.run(BLANK, req())
    expect(r.create).toHaveBeenCalled()
  })

  for (const [status, code, shown] of login) {
    it(`not signed in with ChatGPT (${status})`, async () => {
      const r = rig({ status })
      const e = await failure(r.backend.run(BLANK, req()))
      expect(e.code).toBe(code)
      expect(e.shown).toBe(shown)
      expect(r.create).not.toHaveBeenCalled()
      expect(r.startServer).not.toHaveBeenCalled()
      expect(r.makeDir).not.toHaveBeenCalled()
      // In the sidebar from the start, and off it again.
      expect(r.track).toHaveBeenCalledWith(job, expect.any(Function))
      expect(r.finished).toHaveBeenCalledTimes(1)
    })
  }

  it('a sign-in look that fails takes the job off the sidebar', async () => {
    const r = rig()
    vi.mocked(r.deps.status).mockRejectedValue(new Error('codex login status timed out'))
    const e = await failure(r.backend.run(BLANK, req()))
    expect(e.shown).not.toContain('Claude')
    expect(r.track).toHaveBeenCalledTimes(1)
    expect(r.finished).toHaveBeenCalledTimes(1)
    expect(r.create).not.toHaveBeenCalled()
  })
})

describe('CodexBackend: resuming', () => {
  it('resumes a thread', async () => {
    const r = rig()
    await r.backend.run(BLANK, req({ resumeId: 't-1', effort: 'low' }))
    const fresh = rig()
    await fresh.backend.run(BLANK, req({ effort: 'low' }))
    expect(r.threads).toEqual([{ how: 'resume', id: 't-1', opts: fresh.threads[0].opts }])
  })

  it('a resumed thread that fails before any item is a failed resume', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'turn.failed', error: { message: 'thread t-1 could not be loaded' } }
      ]
    })
    const e = await failure(r.backend.run(BLANK, req({ resumeId: 't-1' })))
    expect(e.code).toBe('resume-failed')
  })

  it('a resumed thread that fails after an item is not a failed resume', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-1' },
        { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Hi' } },
        { type: 'turn.failed', error: { message: 'stream disconnected' } }
      ]
    })
    const e = await failure(r.backend.run(BLANK, req({ resumeId: 't-1' })))
    expect(e.code).toBe('other')
  })

  it('a thread Codex cannot find is a failed resume, so the transcript is replayed', async () => {
    const r = rig({
      events: thenExit(
        [],
        'Codex Exec exited with code 1: Error: No saved session found with ID t-1'
      )
    })
    const e = await failure(r.backend.run(BLANK, req({ resumeId: 't-1' })))
    expect(e.code).toBe('resume-failed')
  })

  it('any failure of a resumed run before its first item is a failed resume', async () => {
    const thrown = rig({ runThrows: new Error('Codex Exec exited with code 1: no rollout found') })
    const e1 = await failure(thrown.backend.run(BLANK, req({ resumeId: 't-1' })))
    expect(e1.code).toBe('resume-failed')
    const exited = rig({
      events: thenExit([{ type: 'thread.started', thread_id: 't-1' }], 'exited with code 1')
    })
    const e2 = await failure(exited.backend.run(BLANK, req({ resumeId: 't-1' })))
    expect(e2.code).toBe('resume-failed')
  })

  it('a resumed run that fails after an item keeps the real failure', async () => {
    const r = rig({
      events: thenExit(
        [
          { type: 'thread.started', thread_id: 't-1' },
          { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Hi' } }
        ],
        'Codex Exec exited with code 1: boom'
      )
    })
    const e = await failure(r.backend.run(BLANK, req({ resumeId: 't-1' })))
    expect(e.code).toBe('other')
    expect(e.shown).toContain('boom')
  })

  it('a resumed run whose lesson tools fail to start is not a failed resume', async () => {
    const r = rig({ serverFails: true })
    const e = await failure(r.backend.run(BLANK, req({ resumeId: 't-1' })))
    expect(e.code).toBe('other')
    expect(e.shown).toBe(tMain('main.engine.errors.chatgpt_tools_failed'))
  })

  it('a resume that comes back as another thread stops and replays the transcript', async () => {
    const r = rig({
      events: [
        { type: 'thread.started', thread_id: 't-2' },
        { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Hi' } },
        { type: 'turn.completed', usage: {} }
      ]
    })
    const q = req({ resumeId: 't-1' })
    const e = await failure(r.backend.run(BLANK, q))
    expect(e.code).toBe('resume-failed')
    expect(r.signals[0].aborted).toBe(true)
    expect(q.written).toEqual([])
    expect(r.removeDir).toHaveBeenCalledTimes(1)
    expect(r.finished).toHaveBeenCalledTimes(1)
  })

  it('a fresh run is never a failed resume', async () => {
    const r = rig({ events: thenExit([], 'No saved session found with ID t-1') })
    const e = await failure(r.backend.run(BLANK, req()))
    expect(e.code).not.toBe('resume-failed')
  })

  it('keeps the resumed id when Codex does not announce it again', async () => {
    const r = rig({ events: [{ type: 'turn.completed', usage: {} }] })
    await expect(r.backend.run(BLANK, req({ resumeId: 't-9' }))).resolves.toMatchObject({
      sessionId: 't-9'
    })
  })
})

describe('CodexBackend: Stop', () => {
  it('Stop', async () => {
    const r = rig({ events: thenHang([{ type: 'thread.started', thread_id: 't-1' }]) })
    const ctl = new AbortController()
    const q = req({ signal: ctl.signal })
    const pending = r.backend.run(BLANK, q)
    await vi.waitFor(() => expect(r.signals).toHaveLength(1))
    ctl.abort()
    const e = await failure(pending)
    expect(e.code).toBe('stopped')
    expect(e.message).toBe('Stopped.')
    expect(r.signals[0].aborted).toBe(true)
    expect(r.track).toHaveBeenCalledWith(job, expect.any(Function))
    expect(r.finished).toHaveBeenCalledTimes(1)
  })

  it('the sidebar stops it too', async () => {
    const r = rig({ events: thenHang([{ type: 'thread.started', thread_id: 't-1' }]) })
    const pending = r.backend.run(BLANK, req())
    await vi.waitFor(() => expect(r.signals).toHaveLength(1))
    r.stops[0]()
    const e = await failure(pending)
    expect(e.code).toBe('stopped')
  })

  it('is in the sidebar while the sign-in is looked at, and Stop works there', async () => {
    const r = rig()
    let answer: (l: CodexLogin) => void = () => undefined
    vi.mocked(r.deps.status).mockImplementation(
      () => new Promise<CodexLogin>((resolve) => (answer = resolve))
    )
    const pending = r.backend.run(BLANK, req())
    await vi.waitFor(() => expect(r.track).toHaveBeenCalledTimes(1))
    expect(r.deps.status).toHaveBeenCalledTimes(1)
    r.stops[0]()
    answer('chatgpt')
    const e = await failure(pending)
    expect(e.code).toBe('stopped')
    expect(r.create).not.toHaveBeenCalled()
    expect(r.finished).toHaveBeenCalledTimes(1)
  })

  it('a run already stopped never starts Codex', async () => {
    const r = rig()
    const ctl = new AbortController()
    ctl.abort()
    const e = await failure(r.backend.run(BLANK, req({ signal: ctl.signal })))
    expect(e.code).toBe('stopped')
    expect(r.inputs).toHaveLength(0)
    // Stopped right after the sign-in look: no folder was made, so none is removed.
    expect(r.makeDir).not.toHaveBeenCalled()
    expect(r.removeDir).not.toHaveBeenCalled()
    expect(r.finished).toHaveBeenCalledTimes(1)
  })
})

describe('CodexBackend: pictures', () => {
  it('pictures go in as files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lc-codex-test-'))
    try {
      const r = rig({ makeDir: async () => dir })
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
      await r.backend.run(
        BLANK,
        req({ images: [{ mediaType: 'image/png', base64: bytes.toString('base64') }] })
      )
      const path = join(dir, 'image-1.png')
      expect(r.inputs[0]).toEqual([
        { type: 'text', text: 'T' },
        { type: 'local_image', path }
      ])
      expect(await readFile(path)).toEqual(bytes)
      expect(r.removeDir).toHaveBeenCalledWith(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('names each picture by its kind', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lc-codex-test-'))
    try {
      const r = rig({ makeDir: async () => dir })
      const one = Buffer.from('x').toString('base64')
      await r.backend.run(
        BLANK,
        req({
          images: [
            { mediaType: 'image/jpeg', base64: one },
            { mediaType: 'image/webp', base64: one },
            { mediaType: 'image/gif', base64: one }
          ]
        })
      )
      expect(r.inputs[0]).toEqual([
        { type: 'text', text: 'T' },
        { type: 'local_image', path: join(dir, 'image-1.jpg') },
        { type: 'local_image', path: join(dir, 'image-2.webp') },
        { type: 'local_image', path: join(dir, 'image-3.gif') }
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('without pictures the input is the text alone', async () => {
    const r = rig()
    await r.backend.run(BLANK, req())
    expect(r.inputs).toEqual(['T'])
  })
})

describe('CodexBackend: cleans up on every exit', () => {
  const exits: Array<{
    name: string
    make: () => Rig
    act?: (r: Rig) => void
    ok?: boolean
    serverStarted?: boolean
  }> = [
    { name: 'success', make: () => rig(), ok: true },
    {
      name: 'the guard stop',
      make: () =>
        rig({
          events: [
            { type: 'thread.started', thread_id: 't-1' },
            { type: 'item.started', item: { id: 'x', type: 'command_execution' } }
          ]
        })
    },
    {
      name: 'Stop',
      make: () => rig({ events: thenHang([{ type: 'thread.started', thread_id: 't-1' }]) }),
      act: (r) => r.stops[0]()
    },
    {
      name: 'turn.failed',
      make: () =>
        rig({
          events: [
            { type: 'thread.started', thread_id: 't-1' },
            { type: 'turn.failed', error: { message: 'boom' } }
          ]
        })
    },
    { name: 'runStreamed throwing', make: () => rig({ runThrows: new Error('spawn ENOENT') }) },
    {
      name: 'startServer rejecting',
      make: () => rig({ serverFails: true }),
      serverStarted: false
    }
  ]
  for (const exit of exits) {
    it(`cleans up on every exit: ${exit.name}`, async () => {
      const r = exit.make()
      const pending = r.backend.run(BLANK, req())
      if (exit.act) {
        await vi.waitFor(() => expect(r.signals).toHaveLength(1))
        exit.act(r)
      }
      if (exit.ok) await pending
      else await expect(pending).rejects.toBeDefined()
      expect(r.close).toHaveBeenCalledTimes(exit.serverStarted === false ? 0 : 1)
      expect(r.removeDir).toHaveBeenCalledTimes(1)
      expect(r.removeDir).toHaveBeenCalledWith(DIR)
      expect(r.finished).toHaveBeenCalledTimes(1)
    })
  }

  it('a cleanup that fails does not hide the result or stop the rest', async () => {
    const r = rig()
    r.close.mockRejectedValue(new Error('close failed'))
    r.removeDir.mockRejectedValue(new Error('rm failed'))
    r.finished.mockImplementation(() => {
      throw new Error('done failed')
    })
    await expect(r.backend.run(BLANK, req())).resolves.toMatchObject({ sessionId: 't-1' })
    expect(r.close).toHaveBeenCalledTimes(1)
    expect(r.removeDir).toHaveBeenCalledTimes(1)
    expect(r.finished).toHaveBeenCalledTimes(1)
  })
})
