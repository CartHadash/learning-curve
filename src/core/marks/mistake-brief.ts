/**
 * The mistakes he keeps making in exams, as the teacher and practice read them: one line per
 * recurring pattern, so they can set up a moment where each would show and let him catch it.
 */
import { patternLabel } from './mistakes'
import type { RecurringMistake } from './types'

export function mistakeBrief(r: RecurringMistake[], topicName: (id: string) => string): string {
  if (!r.length) return ''
  const lines = r.map((m) => {
    const topics = m.topics.length ? ` (${m.topics.map(topicName).join(', ')})` : ''
    return `- ${patternLabel(m.pattern)}: ${m.count} times, ${m.lost} mark${m.lost === 1 ? '' : 's'} lost${topics}`
  })
  return `Mistakes he keeps making in exams (set up a moment where each would show, and let him catch it himself):\n${lines.join('\n')}`
}
