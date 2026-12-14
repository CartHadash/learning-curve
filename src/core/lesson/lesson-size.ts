/** How big the lesson's text is (his choice in the lesson's ⋯ menu, 2026-12-02). */
export type LessonSize = 'small' | 'medium' | 'large'
export const LESSON_SIZES: Array<{ id: LessonSize; label: string }> = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' }
]
export const DEFAULT_LESSON_SIZE: LessonSize = 'medium'
export const isLessonSize = (v: unknown): v is LessonSize =>
  v === 'small' || v === 'medium' || v === 'large'
