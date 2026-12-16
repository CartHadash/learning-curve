import { describe, expect, it } from 'vitest'
import { endsTurn } from '../../src/core/engine/turn-end'

describe('endsTurn', () => {
  it('stops the run at once after a posed check or question, and after setup is done', () => {
    for (const t of ['ask_check', 'ask_question', 'setup_done'] as const)
      expect(endsTurn(t), t).toBe(true)
  })

  it('lets every other lesson or practice tool go on to the next call', () => {
    for (const t of [
      'pose_problem',
      'give_hint',
      'probe_done',
      'set_plan',
      'set_current_node',
      'problem_verdict',
      'lesson_done',
      'practice_done',
      'note_slip',
      'name_lesson',
      'search_library'
    ] as const)
      expect(endsTurn(t), t).toBe(false)
  })
})
