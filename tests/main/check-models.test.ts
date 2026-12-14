import { describe, expect, it, vi } from 'vitest'
import { checkModels } from '../../src/main/ai/check-models'
import type { CompatibleEndpoint } from '../../src/main/engine/openai-compatible-backend'

const models = { quick: '', standard: '', careful: '' }
const endpoint = (over: Partial<CompatibleEndpoint> = {}): CompatibleEndpoint => ({
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  key: 'sk-test-abcdefgh1234',
  models,
  sendEffort: true,
  ...over
})
const reply = (status: number, body: unknown): typeof fetch =>
  vi.fn(
    async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  )

describe('checkModels', () => {
  it('lists ids sorted, de-duplicated, without a models/ prefix', async () => {
    const f = reply(200, { data: [{ id: 'models/b' }, { id: 'a' }, { id: 'a' }] })
    expect(await checkModels(endpoint(), f)).toEqual({ ok: true, models: ['a', 'b'] })
  })

  it('sends the key as a bearer header, and none for a keyless endpoint', async () => {
    const f = reply(200, { data: [] })
    await checkModels(endpoint(), f)
    const [url, init] = (f as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/models')
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: 'Bearer sk-test-abcdefgh1234'
    })
    const g = reply(200, { data: [] })
    await checkModels(
      endpoint({ provider: 'local', baseUrl: 'http://localhost:1234/v1', key: null }),
      g
    )
    const h = (g as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit
    expect(JSON.stringify(h.headers)).not.toMatch(/authorization/i)
  })

  it('explains a refused key', async () => {
    expect(await checkModels(endpoint(), reply(401, {}))).toEqual({
      ok: false,
      message: "OpenAI didn't accept the key. Check it in Settings › AI model."
    })
  })

  it('explains a network failure', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const r = await checkModels(endpoint(), f)
    expect(r.ok).toBe(false)
  })

  it('never shows the key from a body', async () => {
    const r = await checkModels(endpoint(), reply(418, 'bad sk-test-abcdefgh1234 here'))
    expect(JSON.stringify(r)).not.toContain('sk-test-abcdefgh1234')
  })

  it('treats an unreadable list as a failure', async () => {
    const r = await checkModels(endpoint(), reply(200, 'not json'))
    expect(r.ok).toBe(false)
  })

  it('reports a body that fails mid-read as a network problem', async () => {
    const body = new ReadableStream({
      start(c) {
        c.error(new Error('reset'))
      }
    })
    const f = vi.fn(async () => new Response(body, { status: 200 })) as unknown as typeof fetch
    const r = await checkModels(endpoint(), f)
    expect(r).toEqual({
      ok: false,
      message: expect.stringMatching(/reach|connect|internet|network/i)
    })
    expect(JSON.stringify(r)).not.toMatch(/200/)
  })

  it('gives up when the service never answers', async () => {
    const f = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) =>
          init?.signal?.addEventListener('abort', () => rej(new Error('aborted')))
        )
    ) as unknown as typeof fetch
    const r = await checkModels(endpoint(), f, 20)
    expect(r.ok).toBe(false)
  })

  it('refuses redirects', async () => {
    const f = reply(200, { data: [] })
    await checkModels(endpoint(), f)
    expect(((f as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit).redirect).toBe('error')
  })
})
