/**
 * Builds the text the teacher receives at the start of each turn: a short header saying where the
 * lesson is, and (after a check) exactly what he answered, as labelled lines.
 */
import { checkVarietyLine } from './check-variety'
import { codeAnswerLines } from '../code/languages'
import { traceAnswerLines } from '../code/trace'
import type { Answer, Check, Session, Verdict } from '../types'
import { LESSON_LENGTH_LINE, sittingLine, type Sitting } from '../study/sitting'

/** Stands in for the lesson-length request once a conversation has seen it in full. */
export const LESSON_LENGTH_AGAIN = 'Lesson length: still wanted with probe_done, as asked earlier.'

/** The header line naming the files he attached to the lesson (none: no line). */
export function sourcesLine(
  files: ReadonlyArray<{ fileId: number | string; name: string }>
): string {
  if (!files.length) return ''
  const list = files.map((f) => `file ${f.fileId}, ${f.name}`).join('; ')
  return `Files he attached to this lesson (his main material; search_library looks in them first): ${list}.`
}

/** The header without its goal line, for the first turn, whose text gives the goal in full. */
export function withoutGoal(header: string, goal: string): string {
  return header.replace(`\nGoal: ${goal}`, '')
}

/**
 * The header for a turn that continues the same conversation (token fix 2026-12-15): the long
 * lesson-length request, once the conversation has had it in full, becomes a short reminder.
 * Every other line is sent each turn as before, the goal and the attached files included, since
 * they keep the tutor pointed at what he asked for (the 2026-12-15 bench tutor, without the goal
 * line, twice passed over the diagram he had asked for). `known`: the previous turn's full header.
 */
export function resumedHeader(known: string, header: string): string {
  if (!known.split('\n').includes(LESSON_LENGTH_LINE)) return header
  return header
    .split('\n')
    .map((line) => (line === LESSON_LENGTH_LINE ? LESSON_LENGTH_AGAIN : line))
    .join('\n')
}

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
  sitting?: Pick<Sitting, 'minutes' | 'usedSeconds' | 'over'> | null,
  /** He is back after more than a day away (core/lesson/look-back.ts). */
  lookBack?: string | null,
  /** Study time is on: the probe ends with a guess at the lesson's length. */
  askLength?: boolean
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
  if (session.kind === 'lesson' && session.phase === 'probing' && askLength)
    lines.push(LESSON_LENGTH_LINE)
  if (session.kind === 'lesson' && sitting && session.phase !== 'done')
    lines.push(sittingLine(sitting))
  if (session.kind === 'lesson' && session.phase === 'teaching' && lookBack) lines.push(lookBack)
  // A project's card, so a conversation that starts afresh still knows it. A resumed one is sent
  // the line only when it changed.
  if (session.kind === 'lesson' && session.isProject && session.doneCard) {
    const c = session.doneCard
    lines.push(
      `Done card${c.agreed ? ' (agreed)' : ''}: ${c.title}. ${c.points.map((p) => `- ${p}`).join(' ')}`
    )
  }
  return lines.join('\n')
}

/** The mark line; an automatic mark names its check, so the tutor can overrule it (regrade). */
function verdictLine(verdict: Verdict | null, id?: string): string | null {
  const auto = id ? ` (automatically; check id ${id})` : ''
  if (verdict === 'correct') return `Graded: correct${auto}`
  if (verdict === 'incorrect') return `Graded: incorrect${auto}`
  if (verdict === 'judge') return 'Graded: not automatically; judge it yourself'
  return null
}

/**
 * His answer to a check (or question), as the next learner turn. `codeLines` replace the plain
 * code answer (a code project's submission, core/project/submit.ts).
 */
export function formatAnswerTurn(
  check: Check,
  answer: Answer,
  verdict: Verdict | null,
  codeLines?: string[]
): string {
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
    lines.push(...(codeLines ?? codeAnswerLines(answer)))
    if (answer.trace) lines.push(...traceAnswerLines(answer.trace))
  }

  // "I don't know" is marked wrong by definition, so it has nothing to overrule.
  const v = verdictLine(verdict, answer.dontKnow ? undefined : check.id)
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
