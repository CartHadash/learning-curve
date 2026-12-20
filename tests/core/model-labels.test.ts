import { describe, expect, it } from 'vitest'
import { modelLabel } from '../../src/core/ai/model-labels'
import { CATALOGUE } from '../../src/core/ai/providers'

describe('modelLabel', () => {
  it('labels Helium free and best for lessons', () => {
    expect(modelLabel('gemini-helium')).toBe('free_best')
  })
  it('labels Flash-Lite free and light', () => {
    expect(modelLabel('gemini-3.5-flash-lite')).toBe('free_light')
  })
  it('labels Neon and Carbon as needing a paid key', () => {
    expect(modelLabel('gemini-4-neon')).toBe('paid_key')
    expect(modelLabel('gemini-4-carbon')).toBe('paid_key')
  })
  it('reads ids with the models/ prefix the list returns', () => {
    expect(modelLabel('models/gemini-helium')).toBe('free_best')
  })
  it('has no label for anything else', () => {
    expect(modelLabel('gpt-5')).toBeNull()
    expect(modelLabel('')).toBeNull()
  })
})

describe('Gemini defaults', () => {
  it('Standard is Helium, the best free model for lessons', () => {
    expect(CATALOGUE.gemini.defaults.standard).toBe('gemini-helium')
  })
})
