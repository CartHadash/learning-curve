import { describe, expect, it } from 'vitest'
import { ADD_ORDER, CATALOGUE, PROVIDER_IDS, localeId } from '../../src/core/ai/catalogue'
import en from '../../src/shared/locales/en/settings.json'
import ru from '../../src/shared/locales/ru/settings.json'
import enEngine from '../../src/shared/locales/en/main-engine.json'
import ruEngine from '../../src/shared/locales/ru/main-engine.json'

const LOCALE_NAMED = ['claude-sub', 'chatgpt-sub', 'claude-key', 'local', 'custom'] as const

describe('the catalogue', () => {
  it('lists twenty-two unique ids, subscriptions first', () => {
    expect(PROVIDER_IDS).toHaveLength(22)
    expect(new Set(PROVIDER_IDS).size).toBe(22)
    expect(PROVIDER_IDS.slice(0, 2)).toEqual(['claude-sub', 'chatgpt-sub'])
    expect(ADD_ORDER).toEqual(PROVIDER_IDS.slice(2))
    expect(PROVIDER_IDS as readonly string[]).not.toContain('perplexity')
    for (const id of PROVIDER_IDS) expect(CATALOGUE[id].id).toBe(id)
  })

  it('gives every fixed address https and no trailing slash', () => {
    for (const id of PROVIDER_IDS) {
      const e = CATALOGUE[id]
      if (e.kind !== 'compatible' || e.addressEditable) continue
      expect(e.address).toMatch(/^https:\/\/.+[^/]$/)
    }
    expect(CATALOGUE.local.address).toBe('http://localhost:11434/v1')
    expect(CATALOGUE.custom.address).toBe('')
  })

  it('has no key variable or page for the entries that take no key', () => {
    for (const id of PROVIDER_IDS) {
      const e = CATALOGUE[id]
      if (e.key === 'none') {
        expect(e.keyEnv).toBeNull()
        expect(e.keyUrl).toBeNull()
      }
      if (e.keyUrl !== null) expect(e.keyUrl.startsWith('https://')).toBe(true)
    }
  })

  it('names every entry in the catalogue or in both languages', () => {
    for (const id of PROVIDER_IDS) {
      const named = LOCALE_NAMED.includes(id as (typeof LOCALE_NAMED)[number])
      expect(CATALOGUE[id].name === null).toBe(named)
    }
    for (const id of LOCALE_NAMED) {
      const k = localeId(id) as keyof typeof en.ai.providers
      for (const d of [en, ru]) {
        expect(d.ai.providers[k].name).toBeTruthy()
        expect(d.ai.providers[k].short).toBeTruthy()
      }
      const e = localeId(id) as keyof typeof enEngine.providers
      expect(enEngine.providers[e]).toBeTruthy()
      expect(ruEngine.providers[e]).toBeTruthy()
    }
  })

  it('carries the researched defaults', () => {
    expect(CATALOGUE.openai.defaults).toEqual({
      quick: 'gpt-5-mini',
      standard: 'gpt-5',
      careful: 'gpt-5'
    })
    expect(CATALOGUE.vercel.defaults.standard).toBe('')
    expect(CATALOGUE.qwen.addressHost).toBe('.aliyuncs.com')
    expect(CATALOGUE.qwen.addressEditable).toBe(true)
  })
})
