import { describe, expect, it } from 'vitest'
import { sessionColours } from '../../src/core/subjects/session-colours'

describe('sessionColours', () => {
  it("gives each tagged lesson its subject's colour and leaves untagged ones out", () => {
    const subject: Record<string, string | null> = { s1: 'math-aa-hl', s2: null, s3: 'cs-sl' }
    expect(sessionColours(['s1', 's2', 's3'], (id) => subject[id])).toEqual({
      s1: '#A78BFA',
      s3: '#FB923C'
    })
  })

  it('ignores a subject that is no longer in the catalog', () => {
    expect(sessionColours(['s1'], () => 'tok')).toEqual({})
  })
})
