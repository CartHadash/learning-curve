import { describe, expect, it } from 'vitest'
import { sumUsage } from '../../src/core/usage/sum'

describe('sumUsage', () => {
  it('counts each message once however often its usage is reported', () => {
    const totals = sumUsage([
      { id: 'a', usage: { input_tokens: 5, output_tokens: 1 } },
      { id: 'a', usage: { input_tokens: 5, output_tokens: 40, cache_read_input_tokens: 100 } },
      { id: 'b', usage: { input_tokens: 2, output_tokens: 7, cache_creation_input_tokens: 30 } }
    ])
    expect(totals).toEqual({ input: 7, cacheRead: 100, cacheWrite: 30, output: 47 })
  })

  it('is all zeros for no messages', () => {
    expect(sumUsage([])).toEqual({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 })
  })
})
