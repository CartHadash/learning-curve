/** How find_questions answers: one line per real exam question, short enough to scan. */
import type { PastQuestion } from './types'

/** The opening a model sees before choosing a question. */
export const OPENING_MAX = 200

/** The printed heading ("3. [Maximum mark: 7]") says nothing the line doesn't already give. */
const HEADING = /^\s*\d+\s*\.?\s*\[\s*maximum\s+mark\s*:\s*\d+\s*\]\s*/i

export function opening(text: string): string {
  return text.replace(HEADING, '').replace(/\s+/g, ' ').trim().slice(0, OPENING_MAX)
}

/** The found questions as lines; `session` gives a question's session when it has none itself. */
export function formatFound(qs: PastQuestion[], session: (q: PastQuestion) => string): string {
  if (!qs.length) return 'No questions in his files match that. Try fewer filters.'
  return [
    'Questions from his files (id: topic, marks, session. Opening):',
    ...qs.map(
      (q) =>
        `${q.id}: ${q.topic || 'no topic'}, ${q.marks || '?'} marks, ${q.session || session(q) || 'session unknown'}${q.useCount ? `, used ${q.useCount}×` : ''}. ${opening(q.text)}`
    )
  ].join('\n')
}
