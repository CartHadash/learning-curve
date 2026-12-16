/**
 * The papers tool family: find_questions looks up real exam questions from his files, and
 * find_sections the sections of his notes, slides and photos.
 */
import type { FindQuestionsArgs, FindSectionsArgs } from '../../../core/engine/tool-schemas'
import type { ToolResult } from '../model-backend'
import { ENOUGH_LOOKUPS, MAX_LIBRARY_CALLS, type LookupBudget } from './budget'

/** Real exam questions from his files for the lesson's subject (null: the lesson has none). */
export interface QuestionLookup {
  find(sessionId: string, args: FindQuestionsArgs): string | null
}

/** Answers find_questions for one turn. */
export function questionsAnswerer(
  questions: QuestionLookup | undefined,
  sessionId: string,
  budget: LookupBudget
): (args: FindQuestionsArgs) => ToolResult {
  return (args) => {
    if (++budget.calls > MAX_LIBRARY_CALLS) return { text: ENOUGH_LOOKUPS }
    const found = questions?.find(sessionId, args) ?? null
    return {
      text:
        found ??
        'This lesson has no subject yet, so there are no exam questions to look in. Carry on without them.'
    }
  }
}

/** Sections of his notes, slides and photos, as find_sections answers them. */
export interface SectionLookup {
  find(sessionId: string, args: FindSectionsArgs): string
}

/** Answers find_sections for one turn. */
export function sectionsAnswerer(
  sections: SectionLookup | undefined,
  sessionId: string,
  budget: LookupBudget
): (args: FindSectionsArgs) => ToolResult {
  return (args) => {
    if (++budget.calls > MAX_LIBRARY_CALLS) return { text: ENOUGH_LOOKUPS }
    return {
      text:
        sections?.find(sessionId, args) ??
        'He has no notes, slides or photos prepared yet. Carry on without them.'
    }
  }
}
