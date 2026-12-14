import { isPersonaId } from '../personas/persona'

export { isPersonaId }

/**
 * Which Claude teaches a lesson, how hard it thinks, and in which persona. Chosen on the start screen (and
 * remembered for the next lesson) and changeable mid-lesson from the message box.
 *
 * Model ids are the Claude Code aliases, so they follow his CLI login and always mean the
 * current version of each model. Effort is the Agent SDK's effort setting.
 */

export type ModelId = 'sonnet' | 'opus' | 'haiku'
export type EffortId = 'low' | 'medium' | 'high'

export interface LessonOptions {
  model: ModelId
  effort: EffortId
  /** How Claude teaches (tutor personas design 2026-12-03); absent: his default persona. */
  persona?: string
  /** Whether the start screen was last used to teach or to practise (absent: teach). */
  mode?: 'teach' | 'practice'
}

export const MODELS: ReadonlyArray<{
  id: ModelId
  label: string
  note: string
  /** How much of the weekly limit it uses, 1 (little) to 3 (the most). */
  usage: 1 | 2 | 3
}> = [
  { id: 'sonnet', label: 'Sonnet', note: 'Strong teaching at a steady cost', usage: 2 },
  {
    id: 'opus',
    label: 'Opus',
    note: 'The most careful teacher; uses your limit fastest',
    usage: 3
  },
  { id: 'haiku', label: 'Haiku', note: 'Quick and light on your limit; shallower', usage: 1 }
]

export const EFFORTS: ReadonlyArray<{ id: EffortId; label: string; note: string }> = [
  { id: 'low', label: 'Low effort', note: 'Answers fast with little thinking' },
  { id: 'medium', label: 'Medium effort', note: 'Thinks a bit before each reply' },
  { id: 'high', label: 'High effort', note: 'Thinks carefully; slower, uses more' }
]

/** High effort keeps lessons as they were before effort could be chosen. */
export const DEFAULT_LESSON_OPTIONS: LessonOptions = { model: 'sonnet', effort: 'high' }

export const isModel = (v: unknown): v is ModelId => MODELS.some((m) => m.id === v)
export const isEffort = (v: unknown): v is EffortId => EFFORTS.some((e) => e.id === v)

/** Reads options from untrusted input (IPC, stored settings); bad or missing parts fall back. */
export function parseLessonOptions(
  v: unknown,
  fallback: LessonOptions = DEFAULT_LESSON_OPTIONS
): LessonOptions {
  const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}
  const mode = o.mode === 'practice' || o.mode === 'teach' ? o.mode : fallback.mode
  const persona = isPersonaId(o.persona) ? o.persona : fallback.persona
  return {
    model: isModel(o.model) ? o.model : fallback.model,
    effort: isEffort(o.effort) ? o.effort : fallback.effort,
    ...(persona ? { persona } : {}),
    ...(mode ? { mode } : {})
  }
}
