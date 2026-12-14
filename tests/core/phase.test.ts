import { describe, expect, it } from 'vitest'
import { nextPhase } from '../../src/core/engine/phase'

describe('nextPhase', () => {
  it('moves probing → planning on probe_done', () =>
    expect(nextPhase('probing', 'probe_done')).toBe('planning'))
  it('stays in planning after set_plan: the plan waits for his reply', () =>
    expect(nextPhase('planning', 'set_plan')).toBe('planning'))
  it('stays teaching on ask_check', () =>
    expect(nextPhase('teaching', 'ask_check')).toBe('teaching'))
  it('stays probing on ask_check', () => expect(nextPhase('probing', 'ask_check')).toBe('probing'))
  it('re-planning while teaching stays teaching', () =>
    expect(nextPhase('teaching', 'set_plan')).toBe('teaching'))
  it('ends on lesson_done', () => expect(nextPhase('teaching', 'lesson_done')).toBe('done'))
})
