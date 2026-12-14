import { describe, expect, it } from 'vitest'
import { groupOf } from '../../src/renderer/src/components/sessionGroups'

describe('sidebar groups', () => {
  const now = new Date(2026, 10, 17, 15, 0)
  it('sorts lessons into today, this week and earlier', () => {
    expect(groupOf(new Date(2026, 10, 17, 9, 0).toISOString(), now)).toBe('Today')
    expect(groupOf(new Date(2026, 10, 16, 23, 0).toISOString(), now)).toBe('This week')
    expect(groupOf(new Date(2026, 10, 11, 12, 0).toISOString(), now)).toBe('This week')
    expect(groupOf(new Date(2026, 10, 10, 12, 0).toISOString(), now)).toBe('Earlier')
  })
})
