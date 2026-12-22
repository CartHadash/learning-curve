import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LESSON_OPTIONS,
  EFFORTS,
  MODELS,
  isPersonaId,
  parseLessonOptions
} from '../../src/core/lesson/lesson-options'

describe('lesson options', () => {
  it('offers Sonnet, Opus and Haiku, and three effort levels', () => {
    expect(MODELS.map((m) => m.id)).toEqual(['sonnet', 'opus', 'haiku'])
    expect(EFFORTS.map((e) => e.id)).toEqual(['low', 'medium', 'high'])
  })

  it('defaults to Sonnet at medium effort', () => {
    expect(DEFAULT_LESSON_OPTIONS).toEqual({ model: 'sonnet', effort: 'medium' })
  })

  it('keeps valid choices and fills anything missing or unknown from the fallback', () => {
    expect(parseLessonOptions({ model: 'opus', effort: 'low' })).toEqual({
      model: 'opus',
      effort: 'low'
    })
    expect(parseLessonOptions({ model: 'gpt-5', effort: 'max' })).toEqual(DEFAULT_LESSON_OPTIONS)
    expect(parseLessonOptions(undefined, { model: 'haiku', effort: 'medium' })).toEqual({
      model: 'haiku',
      effort: 'medium'
    })
    expect(parseLessonOptions('nonsense')).toEqual(DEFAULT_LESSON_OPTIONS)
  })
})

describe('lesson options: persona (tutor personas 2026-12-03)', () => {
  it('keeps a built-in or one of his files, and drops anything else', () => {
    expect(parseLessonOptions({ persona: 'quick' }).persona).toBe('quick')
    expect(parseLessonOptions({ persona: 'file:My tutor.md' }).persona).toBe('file:My tutor.md')
    expect(parseLessonOptions({ persona: 'file:../x.md' }).persona).toBeUndefined()
    expect(parseLessonOptions({ persona: 'file:a/b.md' }).persona).toBeUndefined()
    expect(parseLessonOptions({ persona: 'nonsense' }).persona).toBeUndefined()
    expect(
      parseLessonOptions({ persona: 'x' }, { ...DEFAULT_LESSON_OPTIONS, persona: 'quick' }).persona
    ).toBe('quick')
  })

  it('isPersonaId knows the ten built-ins and file ids', () => {
    expect(isPersonaId('teach-it-back')).toBe(true)
    expect(isPersonaId('file:Мой учитель.md')).toBe(true)
    expect(isPersonaId('file:..\\x.md')).toBe(false)
    expect(isPersonaId(3)).toBe(false)
  })
})
