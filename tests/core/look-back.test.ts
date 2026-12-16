import { describe, expect, it } from 'vitest'
import { lookBackLine } from '../../src/core/lesson/look-back'

describe('lookBackLine', () => {
  const at = Date.parse('2026-12-15T09:00:00Z')
  it('is silent the same day and asks for a look back after more than a day', () => {
    expect(lookBackLine(null, at)).toBeNull()
    expect(lookBackLine('2026-12-14T21:00:00Z', at)).toBeNull()
    expect(lookBackLine('2026-12-14T08:00:00Z', at)).toMatch(/Back after a day away/)
    expect(lookBackLine('2026-12-11T08:00:00Z', at)).toMatch(/Back after 4 days away/)
  })
})
