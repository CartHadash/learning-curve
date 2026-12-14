import { describe, expect, it } from 'vitest'
import { lostMarksGoal, practiceIdeasGoal, reviewGoal } from '../../src/core/lesson/goals'
import { makeI18n } from '../../src/shared/i18n'

const ru = makeI18n('ru').t

describe('goals the app writes for him', () => {
  it('reads exactly as before in English', () => {
    expect(practiceIdeasGoal(1)).toBe('Practice on one idea from your graph')
    expect(practiceIdeasGoal(4)).toBe('Practice on 4 ideas from your graph')
    expect(reviewGoal(1)).toBe('Review of one idea')
    expect(reviewGoal(5)).toBe('Review of 5 fading ideas')
    expect(lostMarksGoal('Physics SL', ['Kinematics', 'Waves'], 'May 2024 P1')).toBe(
      'Physics SL: Kinematics, Waves (marks lost in "May 2024 P1")'
    )
  })

  it('in Russian, with the right number forms', () => {
    expect(practiceIdeasGoal(1, ru)).toBe('Практика по одной идее из вашего графа знаний')
    expect(practiceIdeasGoal(3, ru)).toBe('Практика по 3 идеям из вашего графа знаний')
    expect(practiceIdeasGoal(21, ru)).toBe('Практика по 21 идее из вашего графа знаний')
    expect(reviewGoal(1, ru)).toBe('Повторение одной идеи')
    expect(reviewGoal(3, ru)).toBe('Повторение 3 угасающих идей')
    expect(reviewGoal(5, ru)).toBe('Повторение 5 угасающих идей')
    expect(lostMarksGoal('Physics SL', ['Kinematics'], 'May 2024 P1', ru)).toBe(
      'Physics SL: Kinematics (потерянные баллы в «May 2024 P1»)'
    )
  })
})
