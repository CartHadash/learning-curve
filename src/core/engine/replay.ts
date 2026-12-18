/**
 * When Claude's own copy of a lesson is gone (expired or deleted), the lesson continues in a fresh
 * conversation that starts with this transcript, rebuilt from what Learning Curve saved.
 */
import type { Check, Message, PlanNode } from '../types'
import type { Problem } from '../practice/types'

function answerText(c: Check): string {
  const a = c.answer
  if (!a) return '(not answered yet)'
  if (a.dontKnow) return "I don't know"
  const parts: string[] = []
  if (a.choiceIndex !== undefined && c.options?.[a.choiceIndex] !== undefined)
    parts.push(c.options[a.choiceIndex])
  if (a.latex) parts.push(a.latex)
  if (a.text?.trim()) parts.push(a.text.trim())
  if (a.code !== undefined) parts.push(`code:\n${a.code}`)
  if (a.trace) parts.push(`trace table:\n${a.trace.rows.map((r) => r.join(' | ')).join('\n')}`)
  if (a.photoPaths?.length) parts.push(`[${a.photoPaths.length} photo(s) of working]`)
  return parts.join(' / ') || '(empty)'
}

function checkLines(c: Check): string[] {
  const label = c.purpose === 'predict' ? 'Prediction' : 'Check'
  const lines = [`${label} (${c.kind}): ${c.prompt}`]
  if (c.options) lines.push(`Options: ${c.options.map((o, i) => `${i + 1}) ${o}`).join('  ')}`)
  const notes: string[] = []
  if (c.verdict && c.verdict !== 'judge') notes.push(c.verdict)
  if (c.answer?.confidence !== undefined) notes.push(`confidence ${c.answer.confidence}%`)
  lines.push(`Learner answered: ${answerText(c)}${notes.length ? ` (${notes.join(', ')})` : ''}`)
  if (c.regrade)
    lines.push(`You re-marked it ${c.verdict} (was ${c.regrade.from}): ${c.regrade.reason}`)
  if (c.answer?.thinking?.trim()) lines.push(`Learner's thinking: ${c.answer.thinking.trim()}`)
  if (c.answer?.readingThinking?.trim())
    lines.push(`Learner's thoughts while reading: ${c.answer.readingThinking.trim()}`)
  return lines
}

/** A practice problem in the replay; its model solution only once it has ended. */
function problemLines(p: Problem): string[] {
  const lines = [`Problem ${p.seq} (${p.mode}, ${p.kind}): ${p.prompt}`]
  if (p.options) lines.push(`Options: ${p.options.map((o, i) => `${i + 1}) ${o}`).join('  ')}`)
  for (const h of p.hints) lines.push(`Hint (level ${h.level}): ${h.text}`)
  const a = p.answer
  if (a) {
    const what = a.dontKnow
      ? "I don't know"
      : a.choiceIndex !== undefined
        ? (p.options?.[a.choiceIndex] ?? '')
        : (a.latex ?? a.text ?? '(photos of working)')
    const sure = a.confidence !== undefined ? ` (confidence ${a.confidence}%)` : ''
    lines.push(`Learner answered: ${what}${sure}`)
  }
  if (p.verdict) {
    const why = p.firstBreak
      ? `; first break: ${p.firstBreak}`
      : p.whatWorked
        ? `; what worked: ${p.whatWorked}`
        : ''
    lines.push(`Verdict: ${p.verdict}${why}`)
  }
  if (p.endedAt) lines.push(`Model solution: ${p.modelSolution}`)
  else lines.push('(This problem is still open.)')
  return lines
}

/** A question cut to its start, enough to tell the checks apart. */
function shortPrompt(prompt: string): string {
  const one = prompt.replace(/\s+/g, ' ').trim()
  return one.length > 90 ? `${one.slice(0, 89)}…` : one
}

/**
 * Every answered check the notes stand in for, exactly as marked: the notes are written by
 * another model, and the results must survive word for word (token fix 2026-12-15).
 */
function resultLines(checks: Check[], upToSeq: number): string[] {
  const done = checks
    .filter((c) => c.messageSeq <= upToSeq && c.answer)
    .sort((a, b) => a.messageSeq - b.messageSeq)
  if (!done.length) return []
  return [
    'His answers before the notes (step · kind · result · confidence · question):',
    ...done.map((c) => {
      // 'judge': an open answer the tutor marked in words, which the notes describe.
      const result = c.answer?.dontKnow
        ? "didn't know"
        : c.verdict === 'judge' || !c.verdict
          ? 'open answer'
          : c.verdict
      const sure = c.answer?.confidence !== undefined ? `${c.answer.confidence}%` : '-'
      const kind = c.purpose === 'predict' ? `${c.kind}, prediction` : c.kind
      return `- ${c.nodeId ?? 'probe'} · ${kind} · ${result} · ${sure} · ${shortPrompt(c.prompt)}`
    }),
    ''
  ]
}

export function buildReplay(
  messages: Message[],
  checks: Check[],
  currentInput: string,
  problems: Problem[] = [],
  /** Compact notes standing in for every message up to upToSeq (study tools design §4). */
  notes?: { text: string; upToSeq: number; plan?: PlanNode[] | null } | null
): string {
  const out = notes
    ? [
        'This lesson continues in a fresh conversation, to save memory. Your own notes on it so far:',
        '',
        notes.text.trim(),
        '',
        ...(notes.plan?.length
          ? [
              'The plan (id · title · status); use these ids with set_current_node and nodeId:',
              ...notes.plan.map((n) => `- ${n.id} · ${n.title} · ${n.status}`),
              ''
            ]
          : []),
        ...resultLines(checks, notes.upToSeq),
        'What happened after the notes, in order:',
        ''
      ]
    : [
        'This lesson was interrupted and is continuing in a fresh conversation. Here is everything so far, in order.',
        ''
      ]
  if (notes) messages = messages.filter((m) => m.seq > notes.upToSeq)
  const bySeq = new Map<number, Check[]>()
  for (const c of checks) bySeq.set(c.messageSeq, [...(bySeq.get(c.messageSeq) ?? []), c])

  for (const m of [...messages].sort((a, b) => a.seq - b.seq)) {
    if (m.role === 'learner') out.push(`Learner: ${m.markdown}`)
    else if (m.role === 'teacher') out.push(`Teacher: ${m.markdown}`)
    else if (m.role === 'divider') out.push(`(The lesson moved on to: ${m.markdown})`)
    else out.push(`Note: ${m.markdown}`)
    for (const c of bySeq.get(m.seq) ?? []) out.push(...checkLines(c))
    for (const p of problems.filter((x) => x.messageSeq === m.seq)) out.push(...problemLines(p))
    out.push('')
  }
  out.push('--- The learner has just responded: ---', '', currentInput)
  return out.join('\n')
}
