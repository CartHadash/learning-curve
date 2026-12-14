import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { ChatGptConnect } from '../../src/main/ai/chatgpt-connect'
import { registerChatGptHandlers } from '../../src/main/ai/chatgpt-ipc'
import { codexLoginStatus } from '../../src/main/ai/codex-login'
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

const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)

let children: FakeChild[]
let open: ReturnType<typeof vi.fn<(url: string) => Promise<void>>>

function register(status: () => Promise<CodexLogin>): ChatGptConnect {
  const connect = new ChatGptConnect({
    spawn: () => {
      const c = new FakeChild()
      children.push(c)
      return c
    },
    codex: () => '/x/codex',
    env: () => ({ PATH: '/bin' }),
    status,
    now: () => 1,
    setInterval: () => 0,
    clearInterval: () => undefined,
    onState: () => undefined
  })
  registerChatGptHandlers({ connect, open })
  return connect
}

beforeEach(() => {
  handlers.clear()
  children = []
  open = vi.fn<(url: string) => Promise<void>>(async () => {})
})
afterEach(() => vi.restoreAllMocks())

describe('chatgpt channels', () => {
  it('registers status, connect, cancel and open', () => {
    register(async () => 'signed-out')
    expect([...handlers.keys()].sort()).toEqual([
      'chatgpt:cancel',
      'chatgpt:connect',
      'chatgpt:open',
      'chatgpt:status'
    ])
  })

  it('connect starts the login and cancel stops it', async () => {
    register(async () => 'signed-out')
    await call('chatgpt:connect')
    expect(children).toHaveLength(1)
    expect(await call('chatgpt:status')).toEqual({ step: 'waiting', since: 1, hasUrl: false })
    await call('chatgpt:cancel')
    expect(children[0].killed).toBe(true)
    expect(await call('chatgpt:status')).toEqual({ step: 'status', login: 'signed-out' })
  })

  it('open opens the auth.openai.com address the login printed', async () => {
    register(async () => 'signed-out')
    await call('chatgpt:connect')
    children[0].stdout.emit('data', 'https://auth.openai.com/oauth/authorize?state=s1\n')
    await call('chatgpt:open')
    expect(open).toHaveBeenCalledWith('https://auth.openai.com/oauth/authorize?state=s1')
  })

  it.each([
    'https://auth.openai.com.evil.example/oauth',
    'https://evil.example/?u=https://auth.openai.com/',
    'https://auth.openai.com:8443/oauth',
    'https://user@auth.openai.com/oauth'
  ])('open refuses %s', async (url) => {
    register(async () => 'signed-out')
    await call('chatgpt:connect')
    children[0].stdout.emit('data', `${url}\n`)
    await call('chatgpt:open')
    expect(open).not.toHaveBeenCalled()
  })

  it('open with no login running opens nothing', async () => {
    register(async () => 'signed-out')
    await call('chatgpt:open')
    expect(open).not.toHaveBeenCalled()
  })

  it('status output never leaves main', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined)
    )
    const run = vi.fn(async () => 'Logged in using an API key - sk-proj-***ABCD\n')
    register(() => codexLoginStatus({ codex: () => '/x/codex', env: () => ({}), run }))
    const reply = (await call('chatgpt:status')) as ChatGptState
    expect(reply).toEqual({ step: 'status', login: 'api-key' })
    expect(JSON.stringify(reply)).not.toContain('sk-')
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })
})
