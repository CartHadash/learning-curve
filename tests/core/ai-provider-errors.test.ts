import { describe, expect, it } from 'vitest'
import {
  describeFault,
  providerLabel,
  rejectsEffort,
  type FaultContext
} from '../../src/core/ai/provider-errors'
import { makeI18n } from '../../src/shared/i18n'

const ctx = (over: Partial<FaultContext> = {}): FaultContext => ({
  provider: 'openai',
  address: 'https://api.openai.com/v1',
  model: 'gpt-5',
  hadImages: false,
  ...over
})
const http = (status: number, body = ''): { kind: 'http'; status: number; body: string } => ({
  kind: 'http',
  status,
  body
})

describe('describeFault', () => {
  it('401 is key-refused', () => {
    expect(describeFault(http(401), ctx())).toEqual({
      code: 'key-refused',
      shown: "OpenAI didn't accept the key. Check it in Settings › AI model."
    })
  })
  it('403 is key-refused', () => {
    expect(describeFault(http(403), ctx()).code).toBe('key-refused')
  })
  it('429 and 402 are quota', () => {
    expect(describeFault(http(429), ctx()).code).toBe('quota')
    expect(describeFault(http(402), ctx({ provider: 'openrouter' })).code).toBe('quota')
  })
  it('5xx is busy', () => {
    expect(describeFault(http(503), ctx()).code).toBe('busy')
  })
  it('network on local names the address', () => {
    expect(
      describeFault(
        { kind: 'network' },
        ctx({ provider: 'local', address: 'http://localhost:11434/v1' })
      )
    ).toEqual({
      code: 'network',
      shown: 'Nothing is answering at http://localhost:11434/v1. Is Ollama or LM Studio running?'
    })
  })
  it('network on a hosted provider names it', () => {
    const r = describeFault({ kind: 'network' }, ctx({ provider: 'gemini' }))
    expect(r.code).toBe('network')
    expect(r.shown).toContain('Google Gemini')
  })
  it('404 about the model is model_not_found', () => {
    const r = describeFault(
      http(404, '{"error":{"message":"The model gpt-9 does not exist"}}'),
      ctx({ model: 'gpt-9' })
    )
    expect(r).toEqual({ code: 'other', shown: "The model gpt-9 wasn't found." })
  })
  it('other 404 is a wrong address', () => {
    const r = describeFault(http(404, 'Not Found'), ctx())
    expect(r.code).toBe('other')
    expect(r.shown).toContain('https://api.openai.com/v1')
    expect(r.shown).toContain('OpenAI-compatible')
  })
  it('a conversation too long for the model has its own sentence (review 2026-12-17)', () => {
    for (const body of [
      '{"error":{"code":"context_length_exceeded","message":"Input too long"}}',
      "This model's maximum context length is 8192 tokens",
      '{"error":{"message":"prompt is too long: 210000 tokens > 200000 maximum"}}',
      'the request exceeds the available context size',
      'Too many tokens in the request'
    ]) {
      const r = describeFault(http(400, body), ctx())
      expect(r.code).toBe('other')
      expect(r.shown).toContain('too long for gpt-5')
      expect(r.shown).toContain('start a new lesson')
    }
    // A limit on tokens per minute is still a limit.
    expect(describeFault(http(429, 'too many tokens per minute'), ctx()).code).toBe('quota')
  })
  it('picture complaints need pictures in the request', () => {
    const body = 'image input not supported'
    expect(describeFault(http(400, body), ctx({ hadImages: true })).shown).toContain(
      "can't read pictures"
    )
    expect(describeFault(http(400, body), ctx()).shown).toContain('answered with an error')
  })
  it('other errors show the body message', () => {
    const r = describeFault(http(418, '{"error":{"message":"teapot"}}'), ctx())
    expect(r.code).toBe('other')
    expect(r.shown).toContain('(teapot)')
  })
  it('falls back to the first 200 characters, then the status', () => {
    expect(describeFault(http(418, 'x'.repeat(300)), ctx()).shown).toContain(`(${'x'.repeat(200)})`)
    expect(describeFault(http(418, ''), ctx()).shown).toContain('(418)')
  })
  it('treats a 400 about the API key as key-refused (Gemini)', () => {
    const plain =
      '{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}'
    expect(describeFault(http(400, plain), ctx({ provider: 'gemini' })).code).toBe('key-refused')
    expect(describeFault(http(400, `[${plain}]`), ctx({ provider: 'gemini' })).code).toBe(
      'key-refused'
    )
    expect(describeFault(http(400, 'API_KEY_INVALID'), ctx()).code).toBe('key-refused')
  })
  it('does not call a 400 a refused key just because it names api_key', () => {
    const a = describeFault(
      http(400, '{"error":{"message":"Unknown field api_key in request"}}'),
      ctx()
    )
    expect(a.code).toBe('other')
    expect(a.shown).toContain('(Unknown field api_key in request)')
    const b = describeFault(
      http(400, '{"error":{"message":"bad tool schema"},"request":{"api_key":"x"}}'),
      ctx()
    )
    expect(b.code).toBe('other')
  })
  it('unwraps an error wrapped in a JSON array', () => {
    const r = describeFault(http(418, '[{"error":{"message":"teapot"}}]'), ctx())
    expect(r.shown).toContain('(teapot)')
  })
  it('caps a long JSON message at 200 characters with an ellipsis', () => {
    const r = describeFault(
      http(418, JSON.stringify({ error: { message: 'y'.repeat(300) } })),
      ctx()
    )
    expect(r.shown).toContain(`(${'y'.repeat(200)}…)`)
  })
  it('gives no detail for an HTML error page', () => {
    const r = describeFault(http(418, '<html><body>Bad gateway</body></html>'), ctx())
    expect(r.shown).toContain('(418)')
    expect(r.shown).not.toContain('<html')
  })
  it('speaks Russian with a Russian t', () => {
    const { t } = makeI18n('ru')
    expect(describeFault(http(401), ctx(), t).shown.startsWith('OpenAI: ключ не принят')).toBe(true)
  })
})

describe('providerLabel', () => {
  it('uses the locale name', () => {
    const { t } = makeI18n('en')
    expect(providerLabel('claude-key', t)).toBe('Anthropic')
    expect(providerLabel('chatgpt-sub', t)).toBe('ChatGPT')
    expect(providerLabel('local', t)).toBe('the model on this Mac')
  })

  it('uses the catalogue brand name', () => {
    const { t } = makeI18n('en')
    expect(providerLabel('deepseek', t)).toBe('DeepSeek')
  })

  it('reads well inside a sentence and at its start', () => {
    const custom = ctx({ provider: 'custom', address: 'https://ai.example.com/v1' })
    const local = ctx({ provider: 'local', address: 'http://localhost:11434/v1' })
    expect(describeFault({ kind: 'network' }, custom).shown).toBe(
      'Learning Curve could not reach the service. Check your internet connection, then press Retry.'
    )
    expect(describeFault(http(401), custom).shown).toBe(
      "The service didn't accept the key. Check it in Settings › AI model."
    )
    expect(describeFault(http(503), local).shown).toBe(
      'The model on this Mac is having trouble right now. Wait a minute, then press Retry.'
    )
    expect(describeFault(http(429), local).shown).toMatch(/^The model on this Mac says a limit/)
    expect(describeFault(http(418, 'teapot'), custom).shown).toBe(
      'The service answered with an error (teapot). Press Retry to try again.'
    )
    const ru = makeI18n('ru').t
    expect(describeFault(http(401), custom, ru).shown).toBe(
      'Сервис: ключ не принят. Проверьте его в Настройках › Модель ИИ.'
    )
  })
})

describe('rejectsEffort', () => {
  it('is true only for 400/422 mentioning reasoning', () => {
    expect(rejectsEffort(400, 'Unknown name "reasoning_effort"')).toBe(true)
    expect(rejectsEffort(422, 'Reasoning not allowed')).toBe(true)
    expect(rejectsEffort(400, 'bad model')).toBe(false)
    expect(rejectsEffort(500, 'reasoning')).toBe(false)
  })
})
