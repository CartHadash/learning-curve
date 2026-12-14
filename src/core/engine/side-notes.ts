/**
 * Side questions: the text the helper gets for one question, and the note that tells the teacher
 * afterwards what he asked on the side.
 */

/** How much of the lesson so far the helper sees: the most recent end, which is what he is reading. */
const LESSON_CONTEXT_CHARS = 5000

export interface SideContextInput {
  goal: string
  planTitles: string[]
  /** The teacher's text so far, oldest first. */
  lessonText: string
  /** The question waiting for his answer, if any: the helper must not answer it for him. */
  openCheck: string | null
  quote: string
  history: Array<{ question: string; answer: string }>
  question: string
}

export function buildSideContext(c: SideContextInput): string {
  const lesson =
    c.lessonText.length > LESSON_CONTEXT_CHARS
      ? `…${c.lessonText.slice(-LESSON_CONTEXT_CHARS)}`
      : c.lessonText
  const parts = [`Lesson goal: ${c.goal}`]
  if (c.planTitles.length) parts.push(`Lesson route: ${c.planTitles.join(' → ')}`)
  parts.push('', 'The lesson so far (most recent part):', lesson, '')
  if (c.openCheck)
    parts.push(
      `A question is waiting for his answer. Do not give away its answer, even indirectly: ${c.openCheck}`,
      ''
    )
  parts.push(`The passage he selected: "${c.quote}"`, '')
  for (const h of c.history) parts.push(`He asked: ${h.question}`, `You answered: ${h.answer}`, '')
  parts.push('His question about it:', c.question)
  return parts.join('\n')
}

/** Side exchanges for the teacher's next turn, or '' when there are none. */
export function formatSideNotes(
  exchanges: Array<{ id: string; quote: string; question: string; answer: string }>
): string {
  if (!exchanges.length) return ''
  const lines = [
    "Since your last turn he asked side questions about the lesson, answered by a helper. They show what puzzled him; a helper's answer doesn't show that he now understands it.",
    ''
  ]
  for (const e of exchanges)
    lines.push(`About "${e.quote}":`, `He asked: ${e.question}`, `Helper: ${e.answer}`, '')
  return lines.join('\n').trimEnd()
}
