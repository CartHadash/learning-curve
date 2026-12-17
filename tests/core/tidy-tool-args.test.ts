import { describe, expect, it } from 'vitest'
import { tidyToolArgs } from '../../src/core/engine/tidy-tool-args'

describe('tidyToolArgs', () => {
  it('drops null fields at any depth, as if they were left out', () => {
    expect(
      tidyToolArgs({ words: 'Hi', options: null, code: { language: 'python', starter: null } })
    ).toEqual({ words: 'Hi', code: { language: 'python' } })
  })

  it('keeps every other value, empty ones included', () => {
    const args = { dependsOn: [], note: '', n: 0, ok: false, nodes: [{ id: 'a', dependsOn: [] }] }
    expect(tidyToolArgs(args)).toEqual(args)
  })

  it('drops nulls inside objects in arrays, and leaves anything that is not an object alone', () => {
    expect(tidyToolArgs({ nodes: [{ id: 'a', note: null }] })).toEqual({ nodes: [{ id: 'a' }] })
    expect(tidyToolArgs(null)).toBeNull()
    expect(tidyToolArgs('text')).toBe('text')
  })
})
