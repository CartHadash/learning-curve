import { describe, expect, it } from 'vitest'
import { modelName } from '../../src/core/ai/model-labels'
import { CATALOGUE } from '../../src/core/ai/providers'

describe('modelName', () => {
  it('names the Gemini models plainly', () => {
    expect(modelName('gemini-3.5-flash-lite')).toBe('Gemini 3.5 Flash-Lite')
    expect(modelName('gemini-helium')).toBe('Gemini Helium')
    expect(modelName('gemini-4-neon')).toBe('Gemini 4 Neon')
    expect(modelName('gemini-4-carbon')).toBe('Gemini 4 Carbon')
  })
  it('reads ids with the models/ prefix the list returns', () => {
    expect(modelName('models/gemini-helium')).toBe('Gemini Helium')
  })
  it('leaves any other id as it is', () => {
    expect(modelName('gpt-5')).toBe('gpt-5')
    expect(modelName('')).toBe('')
  })
})

describe('Gemini defaults', () => {
  it('Standard is Helium, the best free model for lessons', () => {
    expect(CATALOGUE.gemini.defaults.standard).toBe('gemini-helium')
  })
})
