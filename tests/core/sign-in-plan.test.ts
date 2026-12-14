import { describe, expect, it } from 'vitest'
import { isFreePlan } from '../../src/core/setup/sign-in-plan'

describe('isFreePlan', () => {
  it('stops a plan that clearly says free', () => {
    expect(isFreePlan('free')).toBe(true)
    expect(isFreePlan('Free')).toBe(true)
    expect(isFreePlan(' FREE ')).toBe(true)
    for (const p of ['claude_free', 'claude-free', 'CLAUDE_FREE']) expect(isFreePlan(p)).toBe(true)
  })
  it('lets Pro, Max, Team, Enterprise and an unknown plan through', () => {
    for (const p of ['pro', 'max', 'team', 'enterprise', 'max_5x', '', undefined])
      expect(isFreePlan(p)).toBe(false)
  })
})
