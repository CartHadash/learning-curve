import type { ProviderId } from './catalogue'
import type { ModelId } from '../lesson/lesson-options'

/** What the quiet note above a project's message box says (v0.3.0 design, "His answers" 3). */
export type ModelNoteKind = 'use-claude' | 'lightest' | 'lightest-free'

/**
 * Whether a project should suggest a stronger model, and which line. A project asks more of the
 * tutor than a lesson does, so a local model or ChatGPT is pointed to Claude, and the lightest
 * tier of any provider (Haiku, or its quick model) to its standard one. Claude on a free plan
 * can't use the stronger one, so it is told it may stay. Anything else, or a note he already
 * dismissed, is nothing: the note never blocks anything.
 */
export function modelNote(i: {
  provider: ProviderId
  /** The provider runs on his own Mac (Ollama, LM Studio). */
  local: boolean
  /** The tier in use: haiku is the lightest. */
  tier: ModelId
  freePlan: boolean
  dismissed: boolean
}): ModelNoteKind | null {
  if (i.dismissed) return null
  if (i.local || i.provider === 'chatgpt-sub') return 'use-claude'
  if (i.tier !== 'haiku') return null
  return i.freePlan ? 'lightest-free' : 'lightest'
}
