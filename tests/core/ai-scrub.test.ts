import { describe, expect, it } from 'vitest'
import { scrub } from '../../src/core/ai/scrub'

describe('scrub', () => {
  it('hides a known secret', () => {
    expect(scrub('bad key sk-test-abcdef123 here', ['sk-test-abcdef123'])).toBe(
      'bad key [key hidden] here'
    )
  })
  it('hides bearer tokens', () => {
    const out = scrub('Authorization: Bearer abc.def', [])
    expect(out).toContain('Bearer [key hidden]')
    expect(out).not.toContain('abc.def')
  })
  it('hides key-shaped strings', () => {
    expect(scrub('x sk-proj-abcdefgh12 y', [])).toBe('x [key hidden] y')
    expect(scrub(`k AIza${'a'.repeat(30)}`, [])).toBe('k [key hidden]')
  })
  it('leaves short secrets alone', () => {
    expect(scrub('the abc123 thing', ['abc123'])).toBe('the abc123 thing')
  })
})
