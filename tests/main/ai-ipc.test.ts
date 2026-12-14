import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { AiSettings } from '../../src/main/ai/ai-settings'
import { registerAiHandlers } from '../../src/main/ai/ai-ipc'
import { SecretBox } from '../../src/main/ai/secret-box'
import { fakeCipher, memorySettings } from './ai-fakes'
import type { AiView, ModelCheck } from '../../src/core/ai/providers'

const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)
const KEY = 'sk-test-abcdefgh1234'

let changed: ReturnType<typeof vi.fn<() => void>>
let fetchFn: ReturnType<typeof vi.fn>
let open: ReturnType<typeof vi.fn<(url: string) => Promise<void>>>

beforeEach(() => {
  handlers.clear()
  const settings = memorySettings()
  const secrets = new SecretBox({ settings, cipher: fakeCipher() })
  changed = vi.fn<() => void>()
  fetchFn = vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }))
  open = vi.fn<(url: string) => Promise<void>>(async () => {})
  registerAiHandlers({
    ai: new AiSettings({ settings, secrets }),
    changed,
    fetch: fetchFn as unknown as typeof fetch,
    open
  })
})

describe('ai channels', () => {
  it('reports the login as active at first', async () => {
    expect(((await call('ai:get')) as AiView).active).toBe('claude-sub')
  })

  it('rejects unknown providers and non-string values', async () => {
    await expect(call('ai:choose', { provider: 'gpt' })).rejects.toThrow()
    await expect(call('ai:save-key', { provider: 'openai', key: 42 })).rejects.toThrow()
    await expect(
      call('ai:save-key', { provider: 'openai', key: 'x'.repeat(513) })
    ).rejects.toThrow()
    await expect(call('ai:set', { provider: 'local', address: 'x'.repeat(501) })).rejects.toThrow()
    await expect(
      call('ai:set', { provider: 'openai', models: { standard: 'x'.repeat(201) } })
    ).rejects.toThrow()
    expect(changed).not.toHaveBeenCalled()
  })

  it('chooses a provider and saves its key without echoing it', async () => {
    await call('ai:choose', { provider: 'openai' })
    const view = (await call('ai:save-key', { provider: 'openai', key: KEY })) as AiView
    expect(view.active).toBe('openai')
    expect(view.providers.openai.key?.hint).toBe('1234')
    expect(JSON.stringify(view)).not.toContain(KEY)
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('removes a key', async () => {
    await call('ai:save-key', { provider: 'openai', key: KEY })
    const view = (await call('ai:remove-key', { provider: 'openai' })) as AiView
    expect(view.providers.openai.key?.saved).toBe(false)
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('sets and normalises an address', async () => {
    const view = (await call('ai:set', {
      provider: 'local',
      address: 'http://localhost:1234/v1/'
    })) as AiView
    expect(view.providers.local.address).toBe('http://localhost:1234/v1')
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('checks the model list with the saved key', async () => {
    await call('ai:save-key', { provider: 'openai', key: KEY })
    fetchFn.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ id: 'models/gemini-2.5-flash' }, { id: 'gpt-5' }, { id: 'gpt-5' }]
        }),
        { status: 200 }
      )
    )
    const r = (await call('ai:check', { provider: 'openai' })) as ModelCheck
    expect(r).toEqual({ ok: true, models: ['gemini-2.5-flash', 'gpt-5'] })
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/models')
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${KEY}` })
  })

  it('says so when the key is refused', async () => {
    await call('ai:save-key', { provider: 'openai', key: KEY })
    fetchFn.mockResolvedValueOnce(new Response('{}', { status: 401 }))
    expect(await call('ai:check', { provider: 'openai' })).toEqual({
      ok: false,
      message: "OpenAI didn't accept the key. Check it in Settings › AI model."
    })
  })

  it('does not fetch when a needed key is missing', async () => {
    const r = (await call('ai:check', { provider: 'openrouter' })) as ModelCheck
    expect(r.ok).toBe(false)
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('checks a typed local address without a key header', async () => {
    await call('ai:check', { provider: 'local', address: 'http://localhost:9999/v1' })
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('http://localhost:9999/v1/models')
    expect(JSON.stringify((init as RequestInit).headers)).not.toMatch(/authorization/i)
  })

  it('refuses to check an SDK provider', async () => {
    await expect(call('ai:check', { provider: 'claude-key' })).rejects.toThrow()
  })

  it('ignores a typed address for a fixed provider', async () => {
    await call('ai:save-key', { provider: 'openai', key: KEY })
    await call('ai:check', { provider: 'openai', address: 'https://evil.example/v1' })
    expect(fetchFn.mock.calls[0][0]).toBe('https://api.openai.com/v1/models')
  })

  it('says why a typed custom address is not allowed, without fetching', async () => {
    await call('ai:save-key', { provider: 'custom', key: KEY })
    const insecure = (await call('ai:check', {
      provider: 'custom',
      address: 'http://example.com'
    })) as ModelCheck
    const invalid = (await call('ai:check', {
      provider: 'custom',
      address: 'nonsense'
    })) as ModelCheck
    expect(insecure).toEqual({ ok: false, message: expect.stringContaining('https://') })
    expect(insecure).not.toEqual(invalid)
    expect(invalid.ok).toBe(false)
    expect(JSON.stringify([insecure, invalid])).not.toMatch(/saved|missing/i)
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('sends the custom key only to the validated typed address', async () => {
    await call('ai:save-key', { provider: 'custom', key: KEY })
    await call('ai:check', { provider: 'custom', address: 'https://models.example.org/v1/' })
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('https://models.example.org/v1/models')
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${KEY}` })
  })

  it('adds and removes a provider', async () => {
    const added = (await call('ai:add', { provider: 'deepseek' })) as AiView
    expect(added.added).toEqual(['deepseek'])
    const removed = (await call('ai:remove', { provider: 'deepseek' })) as AiView
    expect(removed.added).toEqual([])
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('ai:add and ai:remove reject a non-provider value', async () => {
    for (const channel of ['ai:add', 'ai:remove']) {
      await expect(call(channel, { provider: 'gpt' })).rejects.toThrow()
      await expect(call(channel, { provider: 42 })).rejects.toThrow()
      await expect(call(channel)).rejects.toThrow()
    }
    await expect(call('ai:add', { provider: 'chatgpt-sub' })).rejects.toThrow()
    expect(changed).not.toHaveBeenCalled()
  })

  it("opens a provider's key page, and only an https one", async () => {
    await call('ai:open-key-page', { provider: 'openai' })
    expect(open).toHaveBeenCalledWith('https://platform.openai.com/api-keys')
    open.mockClear()
    await call('ai:open-key-page', { provider: 'local' })
    await call('ai:open-key-page', { provider: 'claude-sub' })
    expect(open).not.toHaveBeenCalled()
    await expect(call('ai:open-key-page', { provider: 'gpt' })).rejects.toThrow()
    expect(changed).not.toHaveBeenCalled()
  })

  it('refuses to check ChatGPT', async () => {
    await expect(call('ai:check', { provider: 'chatgpt-sub' })).rejects.toThrow()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("won't check a Qwen address that isn't Alibaba Cloud's", async () => {
    await call('ai:save-key', { provider: 'qwen', key: KEY })
    expect(
      await call('ai:check', { provider: 'qwen', address: 'https://evil.example/v1' })
    ).toEqual({
      ok: false,
      message:
        "That address doesn't belong to Qwen (Alibaba Cloud), so the key won't be sent there."
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })
})
