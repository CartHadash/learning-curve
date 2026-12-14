import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AI,
  CATALOGUE,
  PROVIDER_IDS,
  choose,
  deriveAdded,
  effectiveModels,
  isProviderId,
  keyHint,
  keyProblem,
  localeId,
  menuModels,
  missingFor,
  modelFor,
  normalizeAddress,
  parseAiConfig,
  providerFields,
  settle,
  tierDefaults,
  type AiConfig,
  type ProviderId,
  type ProviderView,
  type TierModels,
  untouched
} from '../../src/core/ai/providers'

const tm = (quick: string, standard: string, careful: string): TierModels => ({
  quick,
  standard,
  careful
})
const blank = tm('', '', '')
/** The fields of `id` with `models` stored for it (and nothing else stored). */
const fields = (id: ProviderId, models: Partial<TierModels>): ReturnType<typeof providerFields> =>
  providerFields({ ...DEFAULT_AI, providers: { [id]: { models } } }, id)
const BUILD_4 = JSON.stringify({
  active: 'claude-sub',
  chosen: 'gemini',
  providers: {
    local: { address: 'http://localhost:1234/v1' },
    openai: { models: { quick: '' } }
  }
})

describe('ai providers', () => {
  it('lists the providers in order and recognises ids', () => {
    expect(PROVIDER_IDS).toHaveLength(22)
    expect(isProviderId('openai')).toBe(true)
    expect(isProviderId('gpt')).toBe(false)
    expect(localeId('claude-sub')).toBe('claude_sub')
    expect(CATALOGUE.gemini.defaults.careful).toBe('gemini-4-neon')
  })

  it.each([[null], ['nope'], ['{"active":"gpt"}']])('parseAiConfig(%j) is the default', (text) => {
    expect(parseAiConfig(text)).toEqual(DEFAULT_AI)
  })

  it('starts with nothing added', () => {
    expect(DEFAULT_AI.added).toEqual([])
  })

  it('parses a stored config', () => {
    const cfg = parseAiConfig(
      JSON.stringify({
        active: 'openai',
        chosen: 'openai',
        added: ['openai'],
        providers: { openai: { address: 'x' } }
      })
    )
    expect(cfg.active).toBe('openai')
    expect(cfg.providers.openai?.address).toBe('x')
  })

  it('derives added from a key slot when the field is missing', () => {
    expect(
      parseAiConfig('{"active":"openai","chosen":"openai","providers":{}}', (id) => id === 'openai')
        .added
    ).toEqual(['openai'])
  })

  it('carries a Build 4 value over in catalogue order', () => {
    const cfg = parseAiConfig(BUILD_4, (id) => id === 'claude-key')
    expect(cfg.added).toEqual(['openai', 'gemini', 'claude-key', 'local'])
    expect(cfg.providers.local?.address).toBe('http://localhost:1234/v1')
    expect(cfg.providers.openai?.models).toEqual({ quick: '' })
    expect(cfg.chosen).toBe('gemini')
  })

  it('derives added only once', () => {
    const text = JSON.stringify({
      active: 'claude-sub',
      chosen: 'claude-sub',
      added: [],
      providers: {}
    })
    expect(parseAiConfig(text, (id) => id === 'openrouter').added).toEqual([])
  })

  it('drops unknown ids one by one', () => {
    const cfg = parseAiConfig(
      '{"active":"perplexity","chosen":"openai","added":["openai","perplexity"],"providers":{"perplexity":{},"openai":{"models":{"standard":"x"}}}}'
    )
    expect(cfg.active).toBe('claude-sub')
    expect(cfg.chosen).toBe('openai')
    expect(cfg.added).toEqual(['openai'])
    expect(Object.keys(cfg.providers)).toEqual(['openai'])
    expect(cfg.providers.openai?.models?.standard).toBe('x')
  })

  it('always counts the provider in use as added', () => {
    expect(
      parseAiConfig('{"active":"deepseek","chosen":"deepseek","added":[],"providers":{}}').added
    ).toEqual(['deepseek'])
  })

  it('never adds a subscription or the same provider twice', () => {
    const cfg = parseAiConfig(
      '{"active":"chatgpt-sub","chosen":"openai","added":["claude-sub","openai","openai","chatgpt-sub"],"providers":{}}'
    )
    expect(cfg.added).toEqual(['openai'])
    expect(cfg.active).toBe('chatgpt-sub')
  })

  it('keeps the good fields of a half-broken value', () => {
    const cfg = parseAiConfig(
      '{"active":"openai","chosen":7,"providers":{"openai":{"address":3,"models":{"quick":"q","standard":null}},"groq":"x"}}'
    )
    expect(cfg.active).toBe('openai')
    expect(cfg.chosen).toBe('claude-sub')
    expect(cfg.providers).toEqual({ openai: { models: { quick: 'q' } } })
  })

  it('deriveAdded takes entries, key slots and the choice, in catalogue order', () => {
    const cfg: Omit<AiConfig, 'added'> = {
      active: 'claude-sub',
      chosen: 'xai',
      providers: { custom: {}, 'chatgpt-sub': {} }
    }
    expect(deriveAdded(cfg, (id) => id === 'openai' || id === 'claude-sub')).toEqual([
      'openai',
      'xai',
      'custom'
    ])
  })

  it('an empty tier uses the default (the empty-string bug is gone)', () => {
    expect(effectiveModels('openai', { quick: '' })).toEqual(tm('gpt-5-mini', 'gpt-5', 'gpt-5'))
  })

  it('a tier with no catalogue default falls back to the stored Standard', () => {
    expect(effectiveModels('mistral', { standard: 'm-large' })).toEqual(
      tm('mistral-small-latest', 'm-large', 'm-large')
    )
  })

  it('a provider with no defaults uses the stored Standard everywhere', () => {
    expect(effectiveModels('openrouter', { standard: 'S' })).toEqual(tm('S', 'S', 'S'))
    expect(effectiveModels('openrouter', {})).toEqual(blank)
  })

  it('trims stored models', () => {
    expect(effectiveModels('openai', { standard: '  g  ', quick: '   ' })).toEqual(
      tm('gpt-5-mini', 'g', 'gpt-5')
    )
  })

  it('effectiveModels of ChatGPT is blank: the plan chooses', () => {
    expect(effectiveModels('chatgpt-sub', {})).toEqual(blank)
  })

  it('tierDefaults: Standard is the catalogue Standard', () => {
    expect(tierDefaults('openai', { standard: 'x' }).standard).toBe('gpt-5')
    expect(tierDefaults('openrouter', { standard: 'x' }).standard).toBe('')
  })

  it("tierDefaults: Quick and Most careful use the catalogue's own tier first", () => {
    expect(tierDefaults('vercel', {})).toEqual(tm('', '', 'anthropic/claude-opus-5'))
    expect(tierDefaults('mistral', { standard: 'm' }).quick).toBe('mistral-small-latest')
  })

  it('tierDefaults: then the stored Standard', () => {
    expect(tierDefaults('mistral', { standard: ' m-large ' }).careful).toBe('m-large')
    expect(tierDefaults('vercel', { standard: 'v' })).toEqual(
      tm('v', '', 'anthropic/claude-opus-5')
    )
  })

  it("tierDefaults: then the catalogue's Standard", () => {
    expect(tierDefaults('zai', {}).quick).toBe('glm-5.4')
    expect(tierDefaults('zai', { standard: '' }).quick).toBe('glm-5.4')
  })

  it('shows models as stored, with defaults and effective beside them', () => {
    const f = fields('openai', { quick: '' })
    expect(f.models).toEqual(blank)
    expect(f.defaults).toEqual(tm('gpt-5-mini', 'gpt-5', 'gpt-5'))
    expect(f.effective).toEqual(tm('gpt-5-mini', 'gpt-5', 'gpt-5'))
    expect(fields('openai', { careful: 'o3' }).models).toEqual(tm('', '', 'o3'))
  })

  it("never uses a stored Qwen address that isn't Alibaba Cloud's", () => {
    const at = (address: string): string | null =>
      providerFields({ ...DEFAULT_AI, providers: { qwen: { address } } }, 'qwen').address
    expect(at('https://evil.example/v1')).toBe(CATALOGUE.qwen.address)
    expect(at('https://ws-1.maas.aliyuncs.com/v1')).toBe('https://ws-1.maas.aliyuncs.com/v1')
  })

  it('has no address for SDK providers', () => {
    expect(providerFields(DEFAULT_AI, 'claude-key').address).toBeNull()
    expect(providerFields(DEFAULT_AI, 'local').address).toBe('http://localhost:11434/v1')
  })

  it('missingFor: a compatible provider with no Standard anywhere', () => {
    expect(missingFor('vercel', fields('vercel', {}), { key: true, connected: false })).toEqual([
      'standard'
    ])
  })

  it('missingFor: a default Standard is enough', () => {
    expect(missingFor('openai', fields('openai', {}), { key: true, connected: false })).toEqual([])
  })

  it('missingFor: ChatGPT waits to be connected', () => {
    const f = fields('chatgpt-sub', {})
    expect(missingFor('chatgpt-sub', f, { key: false, connected: false })).toEqual(['connect'])
    expect(missingFor('chatgpt-sub', f, { key: false, connected: true })).toEqual([])
  })

  it('missingFor: keys and addresses as before', () => {
    const none = { key: false, connected: false }
    expect(missingFor('openai', fields('openai', {}), none)).toEqual(['key'])
    expect(missingFor('openrouter', fields('openrouter', {}), { ...none, key: true })).toEqual([
      'standard'
    ])
    const local = { ...fields('local', {}), address: '' }
    expect(missingFor('local', local, none)).toEqual(['address', 'standard'])
    const custom = { ...fields('custom', { standard: 'm' }), address: 'https://x.io/v1' }
    expect(missingFor('custom', custom, none)).toEqual([])
    expect(missingFor('claude-key', fields('claude-key', {}), none)).toEqual(['key'])
    expect(missingFor('claude-sub', fields('claude-sub', {}), none)).toEqual([])
  })

  it('choose switches active only when ready', () => {
    expect(choose(DEFAULT_AI, 'openai', () => false)).toMatchObject({
      chosen: 'openai',
      active: 'claude-sub'
    })
    expect(choose(DEFAULT_AI, 'openai', () => true).active).toBe('openai')
  })

  it('settle promotes a chosen provider once ready', () => {
    const base = { added: [], providers: {} }
    expect(
      settle({ ...base, active: 'claude-sub', chosen: 'openai' }, (id) => id === 'openai').active
    ).toBe('openai')
    const same = { ...base, active: 'openai' as const, chosen: 'openai' as const }
    expect(settle(same, () => false)).toEqual(same)
  })

  it('picks a model for a tier', () => {
    const m = tm('', 'S', 'C')
    expect(modelFor(m, 'haiku')).toBe('S')
    expect(modelFor(m, 'opus')).toBe('C')
    expect(modelFor(m, 'claude-x')).toBe('S')
    expect(modelFor(tm('Q', 'S', 'C'), 'haiku')).toBe('Q')
  })

  it('menuModels', () => {
    const providers = Object.fromEntries(
      PROVIDER_IDS.map((id) => {
        const f = fields(id, { standard: 'S' })
        return [id, { models: f.models, defaults: f.defaults }]
      })
    ) as Record<ProviderId, { models: TierModels; defaults: TierModels }>
    expect(menuModels(null)).toBeNull()
    expect(menuModels({ active: 'claude-key', providers })).toBeNull()
    expect(menuModels({ active: 'claude-sub', providers })).toBeNull()
    expect(menuModels({ active: 'openrouter', providers })).toEqual(tm('S', 'S', 'S'))
  })

  it('menuModels with ChatGPT in use shows tier names only', () => {
    const providers = Object.fromEntries(
      PROVIDER_IDS.map((id) => [id, { models: blank, defaults: blank }])
    ) as Record<ProviderId, { models: TierModels; defaults: TierModels }>
    expect(menuModels({ active: 'chatgpt-sub', providers })).toEqual(blank)
  })

  it('menuModels uses the default for a blank tier', () => {
    const f = fields('openai', { careful: '' })
    const providers = { openai: { models: f.models, defaults: f.defaults } } as Record<
      ProviderId,
      { models: TierModels; defaults: TierModels }
    >
    expect(menuModels({ active: 'openai', providers })?.careful).toBe('gpt-5')
  })

  it('normalizes addresses', () => {
    expect(normalizeAddress('custom', ' https://a.io/v1/ ')).toEqual({
      ok: true,
      address: 'https://a.io/v1'
    })
    expect(normalizeAddress('custom', 'http://a.io/v1')).toEqual({ ok: false, problem: 'insecure' })
    expect(normalizeAddress('custom', 'https://user:pw@a.io/v1')).toEqual({
      ok: false,
      problem: 'invalid'
    })
    expect(normalizeAddress('custom', 'http://localhost:8080/v1').ok).toBe(true)
    expect(normalizeAddress('local', 'http://192.168.1.5:11434/v1').ok).toBe(true)
    expect(normalizeAddress('custom', 'ftp://a')).toEqual({ ok: false, problem: 'invalid' })
    expect(normalizeAddress('custom', 'nonsense')).toEqual({ ok: false, problem: 'invalid' })
  })

  it("accepts a Qwen workspace address on Alibaba Cloud's host", () => {
    expect(
      normalizeAddress('qwen', 'https://ws-1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/')
    ).toEqual({
      ok: true,
      address: 'https://ws-1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1'
    })
    expect(normalizeAddress('qwen', 'https://aliyuncs.com/v1').ok).toBe(true)
  })

  it('refuses a Qwen address anywhere else', () => {
    expect(normalizeAddress('qwen', 'https://evil.example/v1')).toEqual({
      ok: false,
      problem: 'foreign'
    })
    expect(normalizeAddress('qwen', 'http://x.aliyuncs.com/v1')).toEqual({
      ok: false,
      problem: 'insecure'
    })
    expect(normalizeAddress('qwen', 'https://aliyuncs.com.evil.io/v1')).toEqual({
      ok: false,
      problem: 'foreign'
    })
    expect(normalizeAddress('qwen', 'https://evilaliyuncs.com/v1')).toEqual({
      ok: false,
      problem: 'foreign'
    })
  })

  it('checks keys', () => {
    expect(keyProblem('  ')).toBe('empty')
    expect(keyProblem('sk a')).toBe('spaces')
    expect(keyProblem('x'.repeat(513))).toBe('too-long')
    expect(keyProblem(' sk-test-123 ')).toBeNull()
    expect(keyHint('sk-test-abcd1234')).toBe('1234')
    expect(keyHint('short')).toBeNull()
  })
})

describe('untouched (Remove without asking, his call 2026-12-06)', () => {
  const blank = (over: Partial<ProviderView> = {}): ProviderView => ({
    address: null,
    models: { quick: '', standard: '', careful: '' },
    defaults: { quick: 'm-q', standard: 'm-s', careful: 'm-c' },
    key: { saved: false, hint: null, unreadable: false },
    missing: [],
    ...over
  })

  it('is untouched with nothing filled in', () => {
    expect(untouched('openai', blank())).toBe(true)
    // A model equal to its default, and a local model's default address, are not his.
    expect(
      untouched('openai', blank({ models: { quick: 'm-q', standard: '', careful: '' } }))
    ).toBe(true)
    expect(untouched('local', blank({ address: 'http://localhost:11434/v1', key: null }))).toBe(
      true
    )
    expect(untouched('custom', blank({ address: '  ', key: null }))).toBe(true)
    expect(untouched('local', blank({ address: 'http://localhost:1234/v1', key: null }))).toBe(true)
  })

  it('a saved or unreadable key, his own address or a typed model is something to lose', () => {
    expect(
      untouched('openai', blank({ key: { saved: true, hint: 'x7Qa', unreadable: false } }))
    ).toBe(false)
    expect(
      untouched('openai', blank({ key: { saved: false, hint: null, unreadable: true } }))
    ).toBe(false)
    expect(untouched('local', blank({ address: 'http://192.168.1.20:11434/v1', key: null }))).toBe(
      false
    )
    expect(
      untouched('openai', blank({ models: { quick: '', standard: 'gpt-x', careful: '' } }))
    ).toBe(false)
  })
})
