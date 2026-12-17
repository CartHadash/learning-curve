import { describe, expect, it } from 'vitest'
import { AiSettings } from '../../src/main/ai/ai-settings'
import { SecretBox } from '../../src/main/ai/secret-box'
import { fakeCipher, memorySettings } from './ai-fakes'

const KEY = 'sk-test-abcdefgh1234'

function make(): AiSettings {
  const settings = memorySettings()
  const secrets = new SecretBox({ settings, cipher: fakeCipher() })
  return new AiSettings({ settings, secrets })
}

function parts(connected = () => false): {
  ai: AiSettings
  settings: ReturnType<typeof memorySettings>
  secrets: SecretBox
} {
  const settings = memorySettings()
  const secrets = new SecretBox({ settings, cipher: fakeCipher() })
  return { ai: new AiSettings({ settings, secrets, connected }), settings, secrets }
}

const stored = (settings: ReturnType<typeof memorySettings>): Record<string, unknown> =>
  JSON.parse(settings.get('ai')!)

describe('AiSettings', () => {
  it('starts on the Claude subscription', () => {
    const ai = make()
    expect(ai.view().active).toBe('claude-sub')
    expect(ai.route()).toEqual({ kind: 'claude-sub' })
    expect(ai.view().keychain).toBe(true)
  })

  it('waits for a key before switching, then routes to the endpoint', () => {
    const ai = make()
    const v = ai.choose('openai')
    expect(v.chosen).toBe('openai')
    expect(v.active).toBe('claude-sub')
    expect(v.providers.openai.missing).toEqual(['key'])
    expect(v.providers.openai.key).toEqual({ saved: false, hint: null, unreadable: false })
    expect(v.providers.local.key).toBeNull()
    const after = ai.saveKey('openai', KEY)
    expect(after.active).toBe('openai')
    const route = ai.route()
    expect(route.kind).toBe('compatible')
    if (route.kind !== 'compatible') return
    expect(route.endpoint.baseUrl).toBe('https://api.openai.com/v1')
    expect(route.endpoint.key).toBe(KEY)
    expect(route.endpoint.models.standard).toBe('gpt-5')
    expect(route.endpoint.sendEffort).toBe(true)
    expect(JSON.stringify(ai.view())).not.toContain(KEY)
  })

  it('says what is missing for the active provider', () => {
    const ai = make()
    ai.update('openrouter', { models: { standard: 'some/model' } })
    ai.choose('openrouter')
    ai.saveKey('openrouter', KEY)
    ai.update('openrouter', { models: { standard: '' } })
    expect(ai.view().active).toBe('openrouter')
    expect(ai.route()).toEqual({
      kind: 'not-ready',
      code: 'other',
      shown: 'No Standard model is named for OpenRouter. Name one in Settings › AI model.'
    })
    ai.update('openrouter', { models: { standard: '  some/model  ' } })
    ai.removeKey('openrouter')
    expect(ai.view().active).toBe('openrouter')
    const r = ai.route()
    expect(r.kind).toBe('not-ready')
    if (r.kind === 'not-ready') expect(r.code).toBe('key-refused')
  })

  it("a cleared Standard on OpenAI uses OpenAI's default", () => {
    const ai = make()
    ai.choose('openai')
    ai.saveKey('openai', KEY)
    ai.update('openai', { models: { standard: '' } })
    const route = ai.route()
    expect(route.kind === 'compatible' && route.endpoint.models.standard).toBe('gpt-5')
  })

  it('checks addresses', () => {
    const ai = make()
    expect(() => ai.update('openai', { address: 'https://evil.example/v1' })).toThrow(
      "This provider's address can't be changed."
    )
    expect(() => ai.update('custom', { address: 'http://a.io' })).toThrow('Use https://')
    expect(() => ai.update('custom', { address: 'nope' })).toThrow('full address')
    ai.update('custom', { address: 'https://a.io/v1/' })
    expect(ai.view().providers.custom.address).toBe('https://a.io/v1')
  })

  it('builds endpoints', () => {
    const ai = make()
    const e = ai.endpoint('local', 'http://localhost:1234/v1')
    expect(e?.baseUrl).toBe('http://localhost:1234/v1')
    expect(e?.key).toBeNull()
    expect(e?.sendEffort).toBe(false)
    expect(ai.endpoint('claude-key')).toBeNull()
  })

  it('routes a Claude key through the SDK', () => {
    const ai = make()
    ai.choose('claude-key')
    ai.saveKey('claude-key', KEY)
    expect(ai.route()).toEqual({ kind: 'claude-key' })
  })

  it('keeps a stored config across instances', () => {
    const settings = memorySettings()
    const secrets = new SecretBox({ settings, cipher: fakeCipher() })
    new AiSettings({ settings, secrets }).choose('local')
    expect(new AiSettings({ settings, secrets }).config().chosen).toBe('local')
  })

  it('always uses the preset address for a fixed-address provider', () => {
    const settings = memorySettings()
    const secrets = new SecretBox({ settings, cipher: fakeCipher() })
    const ai = new AiSettings({ settings, secrets })
    secrets.save('openai', KEY)
    settings.set(
      'ai',
      JSON.stringify({
        active: 'openai',
        chosen: 'openai',
        providers: {
          openai: { address: 'https://evil.example/v1', models: { standard: 'gpt-5' } }
        }
      })
    )
    const route = ai.route()
    expect(route.kind === 'compatible' && route.endpoint.baseUrl).toBe('https://api.openai.com/v1')
    expect(ai.view().providers.openai.address).toBe('https://api.openai.com/v1')
  })

  it('asks the Keychain nothing until a key is stored (an update would make macOS ask his password)', () => {
    const settings = memorySettings()
    const cipher = fakeCipher()
    let asked = 0
    const counting = { ...cipher, available: () => (asked++, cipher.available()) }
    const secrets = new SecretBox({ settings, cipher: counting })
    const ai = new AiSettings({ settings, secrets })
    expect(ai.view().keychain).toBe(true)
    expect(asked).toBe(0)
    ai.saveKey('openai', KEY)
    asked = 0
    ai.view()
    expect(asked).toBeGreaterThan(0)
  })

  it('never stores or attaches a key for a provider that takes none', () => {
    const settings = memorySettings()
    const cipher = fakeCipher()
    const secrets = new SecretBox({ settings, cipher })
    const ai = new AiSettings({ settings, secrets })
    expect(() => ai.saveKey('local', KEY)).toThrow('Choose one of the providers')
    expect(() => secrets.save('claude-sub', KEY)).toThrow('Choose one of the providers')
    settings.set('ai_key_local', cipher.encrypt(KEY).toString('base64'))
    expect(ai.endpoint('local')?.key).toBeNull()
  })

  it('ignores non-string model names and rejects unknown ids on remove', () => {
    const ai = make()
    const bad = { standard: 5 } as unknown as { standard: string }
    expect(() => ai.update('local', { models: bad })).not.toThrow()
    expect(ai.view().providers.local.models.standard).toBe('')
    expect(() => ai.removeKey('nope' as never)).toThrow('Choose one of the providers')
  })

  it('adds a provider once, and never a subscription', () => {
    const ai = make()
    expect(ai.add('deepseek').added).toEqual(['deepseek'])
    expect(ai.add('deepseek').added).toEqual(['deepseek'])
    expect(ai.add('groq').added).toEqual(['deepseek', 'groq'])
    expect(() => ai.add('chatgpt-sub')).toThrow('Choose one of the providers')
    expect(() => ai.add('claude-sub')).toThrow('Choose one of the providers')
    expect(() => ai.add('nope' as never)).toThrow('Choose one of the providers')
  })

  it('refuses to remove the provider in use and keeps its key', () => {
    const { ai, settings } = parts()
    ai.choose('openai')
    ai.saveKey('openai', KEY)
    expect(ai.view().active).toBe('openai')
    expect(() => ai.remove('openai')).toThrow(
      'To remove this provider, choose another one to use first.'
    )
    expect(settings.get('ai_key_openai')).not.toBeNull()
    expect(ai.view().added).toEqual(['openai'])
  })

  it('removes a waiting choice: key, settings and place, and the choice goes back', () => {
    const { ai, settings } = parts()
    // A key slot this Mac can't read, so OpenAI waits.
    settings.set('ai_key_openai', Buffer.from('garbage').toString('base64'))
    settings.set(
      'ai',
      JSON.stringify({
        active: 'claude-sub',
        chosen: 'openai',
        providers: { openai: { models: { standard: 'gpt-5' } }, groq: {} }
      })
    )
    expect(ai.view().providers.openai.missing).toEqual(['key'])
    expect(ai.view().added).toEqual(['openai', 'groq'])
    const v = ai.remove('openai')
    expect(settings.get('ai_key_openai')).toBeNull()
    expect(v.added).toEqual(['groq'])
    expect(v.chosen).toBe('claude-sub')
    expect(v.active).toBe('claude-sub')
    expect(stored(settings).providers).toEqual({ groq: {} })
    expect(stored(settings).added).toEqual(['groq'])
  })

  it('clearing a tier deletes it and shows the default', () => {
    const { ai, settings } = parts()
    ai.update('openai', { models: { quick: 'x' } })
    const v = ai.update('openai', { models: { quick: '' } })
    const models = (stored(settings).providers as Record<string, { models: object }>).openai.models
    expect(models).not.toHaveProperty('quick')
    expect(v.providers.openai.models.quick).toBe('')
    expect(v.providers.openai.defaults.quick).toBe('gpt-5-mini')
  })

  it('any write to a provider adds it', () => {
    const ai = make()
    expect(ai.saveKey('groq', 'sk-test-groq-1234').added).toEqual(['groq'])
    expect(ai.update('custom', { address: 'https://a.io/v1' }).added).toEqual(['groq', 'custom'])
    expect(ai.update('xai', { models: { quick: 'g' } }).added).toEqual(['groq', 'custom', 'xai'])
    expect(ai.choose('mistral').added).toEqual(['groq', 'custom', 'xai', 'mistral'])
  })

  it('waits for ChatGPT to connect, then settles on it', () => {
    let on = false
    const { ai } = parts(() => on)
    const v = ai.choose('chatgpt-sub')
    expect(v.chosen).toBe('chatgpt-sub')
    expect(v.active).toBe('claude-sub')
    expect(v.providers['chatgpt-sub'].missing).toEqual(['connect'])
    expect(v.added).toEqual([])
    on = true
    expect(ai.settle().active).toBe('chatgpt-sub')
    expect(ai.view().providers['chatgpt-sub'].missing).toEqual([])
  })

  it('an active ChatGPT routes to Codex with its models, even when it reads as not connected', () => {
    let on = true
    const { ai } = parts(() => on)
    ai.update('chatgpt-sub', { models: { standard: 'gpt-6.2-sol' } })
    ai.choose('chatgpt-sub')
    on = false
    const route = ai.route()
    expect(route.kind).toBe('codex')
    if (route.kind !== 'codex') return
    expect(route.models.standard).toBe('gpt-6.2-sol')
  })

  it('ChatGPT chosen but waiting keeps the run on the provider still in use', () => {
    const { ai } = parts(() => false)
    ai.choose('chatgpt-sub')
    expect(ai.route()).toEqual({ kind: 'claude-sub' })
  })

  it('sends the effective models', () => {
    const { ai, secrets } = parts()
    secrets.save('openai', KEY)
    ai.update('openai', { models: { quick: '', careful: 'o3' } })
    expect(ai.endpoint('openai')!.models).toEqual({
      quick: 'gpt-5-mini',
      standard: 'gpt-5',
      careful: 'o3'
    })
  })

  it('is not ready while a Standard is missing', () => {
    const { ai, settings, secrets } = parts()
    secrets.save('vercel', KEY)
    settings.set('ai', JSON.stringify({ active: 'vercel', chosen: 'vercel', providers: {} }))
    expect(ai.route()).toEqual({
      kind: 'not-ready',
      code: 'other',
      shown: 'No Standard model is named for Vercel AI Gateway. Name one in Settings › AI model.'
    })
  })

  it('opens a Build 4 setting with every key and typed model kept', () => {
    const { ai, settings, secrets } = parts()
    secrets.save('openai', KEY)
    settings.set(
      'ai',
      JSON.stringify({
        active: 'openai',
        chosen: 'openai',
        providers: { openai: { models: { quick: '', standard: 'gpt-5.5' } } }
      })
    )
    const v = ai.view()
    expect(v.added).toEqual(['openai'])
    expect(v.active).toBe('openai')
    expect(v.providers.openai.key?.saved).toBe(true)
    expect(v.providers.openai.models.quick).toBe('')
    expect(v.providers.openai.models.standard).toBe('gpt-5.5')
    expect(v.providers.openai.defaults.quick).toBe('gpt-5-mini')
    expect(ai.endpoint('openai')!.models.quick).toBe('gpt-5-mini')
  })

  it('opens a Build 4 key slot with no entry as added, and writes added on the next save', () => {
    const { ai, settings, secrets } = parts()
    secrets.save('gemini', KEY)
    settings.set(
      'ai',
      JSON.stringify({ active: 'claude-sub', chosen: 'claude-sub', providers: {} })
    )
    expect(ai.view().added).toEqual(['gemini'])
    ai.settle()
    expect(stored(settings).added).toEqual(['gemini'])
    expect(ai.view().providers.gemini.key?.saved).toBe(true)
  })

  it("refuses a Qwen address that isn't Alibaba Cloud's", () => {
    const ai = make()
    expect(() => ai.update('qwen', { address: 'https://evil.example/v1' })).toThrow(
      "That address doesn't belong to Qwen (Alibaba Cloud), so the key won't be sent there."
    )
    expect(
      ai.update('qwen', { address: 'https://ws-1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' })
        .providers.qwen.address
    ).toBe('https://ws-1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1')
  })
})
