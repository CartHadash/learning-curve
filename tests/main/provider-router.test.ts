// The router with stand-in backends only: no Claude, no provider, and fake sk-test keys.
import { describe, expect, it, vi } from 'vitest'
import { ProviderRouter } from '../../src/main/ai/provider-router'
import type { Route } from '../../src/main/ai/ai-settings'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest,
  type TurnResult
} from '../../src/main/engine/model-backend'
import type { CompatibleEndpoint } from '../../src/main/engine/openai-compatible-backend'
import type { Job } from '../../src/core/processes/claude-processes'
import { failureText } from '../../src/main/engine/model-backend'
import { providerVars } from '../../src/core/ai/provider-errors'
import { tMain } from '../../src/main/language/i18n'

const CHATGPT = providerVars('chatgpt-sub', tMain)

const KEY = 'sk-test-abcdefgh1234'
const job: Job = { kind: 'paper-write', label: 'writing a paper' }
const req: TurnRequest = {
  systemPrompt: 'S',
  text: 'T',
  images: [],
  resumeId: null,
  model: 'haiku',
  toolless: true,
  job,
  onText: () => undefined,
  onToolCall: async () => ({ text: '' })
}
const endpoint: CompatibleEndpoint = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  key: KEY,
  models: { quick: 'q', standard: 's', careful: 'c' },
  sendEffort: false
}

type FakeBackend = ModelBackend & { runTurn: ReturnType<typeof vi.fn> }
const backend = (sessionId: string): FakeBackend => ({
  runTurn: vi.fn(async (): Promise<TurnResult> => ({ sessionId }))
})

function setup(route: Route | (() => Route)): {
  router: ProviderRouter
  subscription: FakeBackend
  withKey: FakeBackend
  compatible: { run: ReturnType<typeof vi.fn> }
  codex: { run: ReturnType<typeof vi.fn> }
  routeFn: ReturnType<typeof vi.fn>
} {
  const subscription = backend('sub')
  const withKey = backend('key')
  const compatible = { run: vi.fn(async (): Promise<TurnResult> => ({ sessionId: 'compat' })) }
  const codex = { run: vi.fn(async (): Promise<TurnResult> => ({ sessionId: 'codex' })) }
  const routeFn = vi.fn(typeof route === 'function' ? route : () => route)
  const router = new ProviderRouter({
    route: routeFn,
    subscription,
    withKey,
    compatible,
    codex,
    secrets: () => [KEY]
  })
  return { router, subscription, withKey, compatible, codex, routeFn }
}

describe('ProviderRouter: which backend runs the call', () => {
  it('claude-sub goes to the subscription only', async () => {
    const s = setup({ kind: 'claude-sub' })
    await expect(s.router.runTurn(req)).resolves.toEqual({ sessionId: 'sub' })
    expect(s.subscription.runTurn).toHaveBeenCalledWith(req)
    expect(s.withKey.runTurn).not.toHaveBeenCalled()
    expect(s.compatible.run).not.toHaveBeenCalled()
  })

  it('claude-key goes to the key backend only', async () => {
    const s = setup({ kind: 'claude-key' })
    await expect(s.router.runTurn(req)).resolves.toEqual({ sessionId: 'key' })
    expect(s.withKey.runTurn).toHaveBeenCalledWith(req)
    expect(s.subscription.runTurn).not.toHaveBeenCalled()
    expect(s.compatible.run).not.toHaveBeenCalled()
  })

  it('compatible goes to the compatible backend with its endpoint', async () => {
    const s = setup({ kind: 'compatible', endpoint })
    await expect(s.router.runTurn(req)).resolves.toEqual({ sessionId: 'compat' })
    expect(s.compatible.run).toHaveBeenCalledWith(endpoint, req)
    expect(s.subscription.runTurn).not.toHaveBeenCalled()
    expect(s.withKey.runTurn).not.toHaveBeenCalled()
  })

  it('not-ready fails with its code and sentence and calls no backend', async () => {
    const shown = 'OpenAI needs a key. Add it in Settings › AI model.'
    const s = setup({ kind: 'not-ready', code: 'key-refused', shown })
    await expect(s.router.runTurn(req)).rejects.toMatchObject({
      name: 'BackendError',
      code: 'key-refused',
      shown
    })
    expect(s.subscription.runTurn).not.toHaveBeenCalled()
    expect(s.withKey.runTurn).not.toHaveBeenCalled()
    expect(s.compatible.run).not.toHaveBeenCalled()
  })
})

describe('ProviderRouter: reads the route once per call', () => {
  it('asks for the route exactly once per runTurn', async () => {
    const s = setup({ kind: 'claude-sub' })
    await s.router.runTurn(req)
    expect(s.routeFn).toHaveBeenCalledTimes(1)
    await s.router.runTurn(req)
    expect(s.routeFn).toHaveBeenCalledTimes(2)
  })

  it('a route changed while the call is pending does not change who finishes it', async () => {
    let current: Route = { kind: 'claude-sub' }
    const s = setup(() => current)
    let finish!: (r: TurnResult) => void
    s.subscription.runTurn.mockImplementation(
      () => new Promise<TurnResult>((resolve) => (finish = resolve))
    )
    const pending = s.router.runTurn(req)
    current = { kind: 'claude-key' }
    finish({ sessionId: 'sub-late' })
    await expect(pending).resolves.toEqual({ sessionId: 'sub-late' })
    expect(s.withKey.runTurn).not.toHaveBeenCalled()
    expect(s.routeFn).toHaveBeenCalledTimes(1)
  })

  it("a failure is worded for the route the call started on, not today's", async () => {
    let current: Route = { kind: 'claude-sub' }
    const s = setup(() => current)
    let fail!: (e: unknown) => void
    s.subscription.runTurn.mockImplementation(
      () => new Promise<TurnResult>((_resolve, reject) => (fail = reject))
    )
    const pending = s.router.runTurn(req)
    current = { kind: 'claude-key' }
    fail(new BackendError('signed-out', 'authentication_failed'))
    await expect(pending).rejects.toMatchObject({ code: 'signed-out', shown: undefined })
  })
})

describe('ProviderRouter: the router scrubs every saved key', () => {
  it('takes the key out of a BackendError, keeping its code', async () => {
    const s = setup({ kind: 'compatible', endpoint })
    s.compatible.run.mockRejectedValue(new BackendError('other', `bad ${KEY}`, `shown ${KEY}`))
    const e = (await s.router.runTurn(req).catch((x: unknown) => x)) as BackendError
    expect(e).toBeInstanceOf(BackendError)
    expect(e.code).toBe('other')
    expect(e.message).not.toContain(KEY)
    expect(e.shown).toBeDefined()
    expect(e.shown).not.toContain(KEY)
  })

  it('turns a plain Error into a BackendError without the key', async () => {
    const s = setup({ kind: 'claude-key' })
    s.withKey.runTurn.mockRejectedValue(new Error(`connect ECONNREFUSED with ${KEY}`))
    const e = (await s.router.runTurn(req).catch((x: unknown) => x)) as BackendError
    expect(e).toBeInstanceOf(BackendError)
    expect(e.code).toBe('network')
    expect(e.message).not.toContain(KEY)
  })

  it('scrubs a key that only the saved list knows (no sk- shape)', async () => {
    const odd = 'zz-not-a-pattern-key-123456'
    const router = new ProviderRouter({
      route: () => ({ kind: 'claude-sub' }),
      subscription: {
        runTurn: async () => {
          throw new Error(`leaked ${odd}`)
        }
      },
      withKey: backend('key'),
      compatible: { run: vi.fn() },
      secrets: () => [odd]
    })
    const e = (await router.runTurn(req).catch((x: unknown) => x)) as BackendError
    expect(e.message).not.toContain(odd)
  })
})

describe('ProviderRouter: a failure path that cannot fail', () => {
  it('when the saved keys cannot be read (database closed at quit), the real failure survives', async () => {
    const router = new ProviderRouter({
      route: () => ({ kind: 'claude-sub' }),
      subscription: {
        runTurn: async () => {
          throw new BackendError('network', 'offline')
        }
      },
      withKey: backend('key'),
      compatible: { run: vi.fn() },
      secrets: () => {
        throw new Error('The database connection is not open')
      }
    })
    await expect(router.runTurn(req)).rejects.toMatchObject({
      name: 'BackendError',
      code: 'network',
      message: 'offline'
    })
  })

  it('rethrows the very same error when there was nothing to scrub, keeping its stack', async () => {
    const s = setup({ kind: 'claude-sub' })
    const original = new BackendError('busy', 'overloaded')
    s.subscription.runTurn.mockRejectedValue(original)
    await expect(s.router.runTurn(req)).rejects.toBe(original)
  })
})

describe('ProviderRouter: codes kept through the router', () => {
  it('resume-failed keeps its code through the router', async () => {
    for (const route of [{ kind: 'claude-sub' }, { kind: 'claude-key' }] as Route[]) {
      const s = setup(route)
      const inner = route.kind === 'claude-sub' ? s.subscription : s.withKey
      inner.runTurn.mockRejectedValue(new BackendError('resume-failed', 'No conversation found'))
      await expect(s.router.runTurn(req)).rejects.toMatchObject({
        name: 'BackendError',
        code: 'resume-failed'
      })
    }
    const s = setup({ kind: 'compatible', endpoint })
    s.compatible.run.mockRejectedValue(new BackendError('resume-failed', 'No conversation found'))
    await expect(s.router.runTurn(req)).rejects.toMatchObject({ code: 'resume-failed' })
  })
})

describe('ProviderRouter: Claude with a key', () => {
  it('a refused sign-in on the key route is a refused key, named Anthropic', async () => {
    const s = setup({ kind: 'claude-key' })
    s.withKey.runTurn.mockRejectedValue(new BackendError('signed-out', 'Invalid API key'))
    await expect(s.router.runTurn(req)).rejects.toMatchObject({
      code: 'key-refused',
      shown: "Anthropic didn't accept the key. Check it in Settings › AI model."
    })
  })

  it('a limit on the key route names Anthropic', async () => {
    const s = setup({ kind: 'claude-key' })
    s.withKey.runTurn.mockRejectedValue(new BackendError('quota', 'rate_limit'))
    await expect(s.router.runTurn(req)).rejects.toMatchObject({
      code: 'quota',
      shown:
        'Anthropic says a limit was reached or the credit ran out. Wait a little or check your account there, then press Retry.'
    })
  })

  it('on the subscription, signed-out stays signed-out with no sentence of its own', async () => {
    const s = setup({ kind: 'claude-sub' })
    s.subscription.runTurn.mockRejectedValue(new BackendError('signed-out', 'not logged in'))
    await expect(s.router.runTurn(req)).rejects.toMatchObject({
      code: 'signed-out',
      shown: undefined
    })
  })
})

describe('ProviderRouter: ChatGPT through Codex', () => {
  const models = { quick: '', standard: 'gpt-6.2-sol', careful: '' }

  it('a codex route goes to the Codex backend with its models', async () => {
    const s = setup({ kind: 'codex', models })
    await expect(s.router.runTurn(req)).resolves.toEqual({ sessionId: 'codex' })
    expect(s.codex.run).toHaveBeenCalledWith(models, req)
    expect(s.subscription.runTurn).not.toHaveBeenCalled()
    expect(s.compatible.run).not.toHaveBeenCalled()
  })

  it('a Codex failure comes out with any saved key hidden', async () => {
    const s = setup({ kind: 'codex', models })
    s.codex.run.mockRejectedValue(new BackendError('other', `boom ${KEY}`, `shown ${KEY}`))
    const e = (await s.router.runTurn(req).catch((x: unknown) => x)) as BackendError
    expect(e.code).toBe('other')
    expect(e.message).toContain('[key hidden]')
    expect(e.message).not.toContain(KEY)
    expect(e.shown).not.toContain(KEY)
  })

  it("a Codex failure never reaches him in Claude's words", async () => {
    const cases: Array<[unknown, string]> = [
      [new Error('not logged in (401)'), tMain('main.engine.errors.chatgpt_signed_out')],
      [
        new BackendError('signed-out', 'authentication failed'),
        tMain('main.engine.errors.chatgpt_signed_out')
      ],
      [
        new BackendError('quota', 'usage limit'),
        tMain('main.engine.errors.chatgpt_limit', { message: 'usage limit' })
      ],
      [new Error('ECONNREFUSED'), tMain('main.engine.errors.provider_network', CHATGPT)],
      [
        new Error("Cannot find package '@openai/codex-sdk'"),
        tMain('main.engine.errors.chatgpt_missing')
      ],
      [new BackendError('busy', 'overloaded'), tMain('main.engine.errors.provider_busy', CHATGPT)],
      [
        new BackendError('other', 'odd'),
        tMain('main.engine.errors.provider_other', { ...CHATGPT, detail: 'odd' })
      ]
    ]
    for (const [thrown, shown] of cases) {
      const s = setup({ kind: 'codex', models })
      s.codex.run.mockRejectedValue(thrown)
      const e = (await s.router.runTurn(req).catch((x: unknown) => x)) as BackendError
      expect(e).toBeInstanceOf(BackendError)
      expect(e.shown).toBe(shown)
      expect(failureText(e).text).not.toContain('Claude')
    }
  })

  it('a Codex sentence already given, a Stop and a failed resume pass through', async () => {
    const own = new BackendError('other', 'codex used web_search', 'Codex tried…')
    for (const thrown of [
      own,
      new BackendError('stopped', 'Stopped.'),
      new BackendError('resume-failed', 'No saved session found with ID t-1')
    ]) {
      const s = setup({ kind: 'codex', models })
      s.codex.run.mockRejectedValue(thrown)
      await expect(s.router.runTurn(req)).rejects.toBe(thrown)
    }
  })

  it('without a Codex backend, a codex route is not ready', async () => {
    const router = new ProviderRouter({
      route: () => ({ kind: 'codex', models }),
      subscription: backend('sub'),
      withKey: backend('key'),
      compatible: { run: vi.fn() },
      secrets: () => []
    })
    await expect(router.runTurn(req)).rejects.toMatchObject({
      name: 'BackendError',
      code: 'other',
      shown:
        "Codex couldn't be started from inside Learning Curve. Reinstall the app, then press Retry."
    })
  })
})
