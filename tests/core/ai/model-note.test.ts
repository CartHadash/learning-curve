import { describe, expect, it } from 'vitest'
import { modelNote } from '../../../src/core/ai/model-note'
import type { ProviderId } from '../../../src/core/ai/catalogue'
import type { ModelId } from '../../../src/core/lesson/lesson-options'

const base = {
  provider: 'claude-sub' as ProviderId,
  local: false,
  tier: 'sonnet' as ModelId,
  freePlan: false,
  dismissed: false
}

describe('modelNote', () => {
  it('a local model is told Claude works best', () => {
    expect(modelNote({ ...base, provider: 'local', local: true })).toBe('use-claude')
    // Whatever tier it is on.
    expect(modelNote({ ...base, provider: 'local', local: true, tier: 'haiku' })).toBe('use-claude')
  })

  it('ChatGPT is told Claude works best', () => {
    expect(modelNote({ ...base, provider: 'chatgpt-sub' })).toBe('use-claude')
  })

  it('Claude on its lightest model is told to pick a stronger one', () => {
    expect(modelNote({ ...base, tier: 'haiku' })).toBe('lightest')
    expect(modelNote({ ...base, provider: 'claude-key', tier: 'haiku' })).toBe('lightest')
  })

  it('Claude on its lightest model on a free plan is told it can stay', () => {
    expect(modelNote({ ...base, tier: 'haiku', freePlan: true })).toBe('lightest-free')
  })

  it('Claude on Sonnet or Opus gets nothing', () => {
    expect(modelNote({ ...base, tier: 'sonnet' })).toBeNull()
    expect(modelNote({ ...base, tier: 'opus' })).toBeNull()
    expect(modelNote({ ...base, tier: 'sonnet', freePlan: true })).toBeNull()
  })

  it('a provider with a key on its quick tier is told to pick a stronger one', () => {
    expect(modelNote({ ...base, provider: 'deepseek', tier: 'haiku' })).toBe('lightest')
    expect(modelNote({ ...base, provider: 'gemini', tier: 'haiku' })).toBe('lightest')
    expect(modelNote({ ...base, provider: 'gemini', tier: 'sonnet' })).toBeNull()
  })

  it('once dismissed it says nothing, for every case', () => {
    expect(modelNote({ ...base, provider: 'local', local: true, dismissed: true })).toBeNull()
    expect(modelNote({ ...base, provider: 'chatgpt-sub', dismissed: true })).toBeNull()
    expect(modelNote({ ...base, tier: 'haiku', dismissed: true })).toBeNull()
  })
})
