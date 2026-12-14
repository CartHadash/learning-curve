/**
 * Builds the text the teacher receives at the start of each turn: a short header saying where the
 * lesson is, and (after a check) exactly what he answered, as labelled lines.
 */
import { checkVarietyLine } from './check-variety'
import { codeAnswerLines } from '../code/languages'
import { traceAnswerLines } from '../code/trace'
import type { Answer, Check, Session, Verdict } from '../types'
import { sittingLine, type Sitting } from '../study/sitting'

/** Reminds the teacher of a visual made with the plan, when its step comes. */
export const visualWaiting = (title: string): string =>
  `A visual was made for this step: "${title}". Call show_visual when its idea comes up.`

/** Where the lesson stands. Sent at the top of every turn, so the system prompt never changes (cache-friendly). */
export function turnHeader(
  session: Session,
  checks: readonly Pick<Check, 'kind' | 'nodeId'>[] = [],
  /** The title of the visual made for the current step, while it waits to be shown. */
  visual?: string,
  /** The sitting he is in, once the clock has run (run 3). */
  sitting?: Pick<Sitting, 'minutes' | 'usedSeconds' | 'over'> | null
): string {
  const lines = [`[Phase: ${session.phase}]`, `Goal: ${session.goal}`]
  const node = session.plan?.find((n) => n.id === session.currentNodeId)
  if (node) lines.push(`Current plan step: ${node.title} (${node.id})`)
  // After he picked a step on the map himself, earlier steps can still be waiting.
  const at = session.plan?.findIndex((n) => n.id === session.currentNodeId) ?? -1
  const behind = (session.plan ?? []).filter((n, i) => i < at && n.status === 'todo')
  if (session.phase === 'teaching' && behind.length)
    lines.push(`Earlier steps still to do: ${behind.map((n) => `${n.title} (${n.id})`).join('; ')}`)
  if (session.kind === 'lesson' && !session.shortTitle?.trim())
    lines.push(
      'Lesson name: none yet. Call name_lesson once with a short name (at most 40 characters).'
    )
  if (session.kind === 'lesson' && session.phase === 'teaching') {
    const variety = checkVarietyLine(checks)
    if (variety) lines.push(variety)
    if (visual) lines.push(visualWaiting(visual))
  }
  if (session.kind === 'lesson' && sitting && session.phase !== 'done')
    lines.push(sittingLine(sitting))
  return lines.join('\n')
}

function verdictLine(verdict: Verdict | null): string | null {
  if (verdict === 'correct') return 'Graded: correct'
  if (verdict === 'incorrect') return 'Graded: incorrect'
  if (verdict === 'judge') return 'Graded: not automatically; judge it yourself'
  return null
}

/** His answer to a check (or question), as the next learner turn. */
export function formatAnswerTurn(check: Check, answer: Answer, verdict: Verdict | null): string {
  const lines = [`Question: ${check.prompt}`]
  if (check.purpose === 'predict')
    lines.push(
      'This was a prediction, asked before the explanation: use it to pitch the explanation, and never treat a wrong guess as a miss.'
    )

  if (answer.justTell) {
    lines.push(
      'He pressed "Just tell me": explain it directly this time, then check it from another angle.'
    )
  } else if (answer.dontKnow) {
    lines.push("Answer: I don't know")
  } else {
    if (answer.choiceIndex !== undefined && check.options?.[answer.choiceIndex] !== undefined)
      lines.push(`Answer: ${check.options[answer.choiceIndex]}`)
    if (answer.latex !== undefined) lines.push(`Answer (LaTeX): ${answer.latex}`)
    if (answer.text !== undefined && answer.text.trim()) lines.push(`Answer: ${answer.text.trim()}`)
    lines.push(...codeAnswerLines(answer))
    if (answer.trace) lines.push(...traceAnswerLines(answer.trace))
  }

  const v = verdictLine(verdict)
  if (v) lines.push(v)
  if (!answer.dontKnow && answer.confidence !== undefined)
    lines.push(`Confidence: ${answer.confidence}%`)
  if (answer.thinking?.trim()) lines.push(`Thinking: ${answer.thinking.trim()}`)
  if (answer.readingThinking?.trim()) lines.push(`While reading: ${answer.readingThinking.trim()}`)
  if (answer.photoPaths?.length)
    lines.push(`Photos of working attached: ${answer.photoPaths.length}`)

  lines.push('', 'Continue.')
  return lines.join('\n')
}
