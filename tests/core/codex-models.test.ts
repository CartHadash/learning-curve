import { describe, expect, it } from 'vitest'
import { codexTierDefaults, listedCodexModels } from '../../src/core/ai/codex-models'

// The shape of <CODEX_HOME>/models_cache.json for a free ChatGPT plan (2026-12-17), trimmed.
const FREE = {
  fetched_at: '2026-12-17T16:45:00Z',
  models: [
    { slug: 'gpt-reserve', visibility: 'hide', priority: 1, description: 'Fast and affordable.' },
    {
      slug: 'gpt-6-luna',
      visibility: 'list',
      priority: 2,
      description: 'Fast and affordable model for easier tasks.'
    },
    { slug: 'gpt-5.6-terra', visibility: 'hide', priority: 3, description: 'Legacy balanced.' },
    {
      slug: 'gpt-5.6-luna',
      visibility: 'list',
      priority: 4,
      description: 'Legacy fast model for simpler tasks.'
    }
  ]
}

describe('listedCodexModels', () => {
  it('keeps the listed models, in Codex’s order, and drops hidden ones', () => {
    expect(listedCodexModels(FREE).map((m) => m.slug)).toEqual(['gpt-6-luna', 'gpt-5.6-luna'])
  })

  it('reads anything else as no models', () => {
    for (const bad of [null, {}, { models: 'x' }, { models: [{ visibility: 'list' }] }])
      expect(listedCodexModels(bad)).toEqual([])
  })
})

describe('codexTierDefaults', () => {
  it('gives Quick a fast, current model and the others Codex’s first choice', () => {
    const list = [
      { slug: 'gpt-6.2-sol', description: 'Our most capable model.' },
      { slug: 'gpt-5.6-luna', description: 'Legacy fast model for simpler tasks.' },
      { slug: 'gpt-6-luna', description: 'Fast and affordable model for easier tasks.' }
    ]
    expect(codexTierDefaults(list)).toEqual({
      quick: 'gpt-6-luna',
      standard: 'gpt-6.2-sol',
      careful: 'gpt-6.2-sol'
    })
  })

  it('on a free plan every tier gets its one current model', () => {
    expect(codexTierDefaults(listedCodexModels(FREE))).toEqual({
      quick: 'gpt-6-luna',
      standard: 'gpt-6-luna',
      careful: 'gpt-6-luna'
    })
  })

  it('leaves every tier to Codex when nothing is known', () => {
    expect(codexTierDefaults([])).toEqual({ quick: '', standard: '', careful: '' })
  })
})
