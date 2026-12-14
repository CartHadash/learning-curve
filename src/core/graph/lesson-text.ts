/**
 * A lesson written out for the idea extractor: the goal, what the probe found, the plan, then the
 * teaching and his answers in order. When it is too long, the oldest teaching is left out first,
 * since a lesson's later steps build on and restate its earlier ones.
 */
import type { Check, Message, Session } from '../types'

const MAX_ITEM = 1500

function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

function answerOf(c: Check): string {
  const a = c.answer!
  if (a.dontKnow) return "I don't know"
  if (a.skipped) return '(set aside)'
  if (a.choiceIndex !== undefined) return c.options?.[a.choiceIndex] ?? ''
  return a.latex ?? a.text ?? (a.photoPaths?.length ? '(photos of working)' : '')
}

function checkText(c: Check): string | null {
  if (!c.answer || c.kind === 'question') return null
  if (c.purpose === 'predict')
    return `Prediction asked before teaching (a guess, not a mistake): ${c.prompt}\nHe guessed: ${answerOf(c)}`
  const result =
    c.verdict === 'correct' ? 'right' : c.verdict === 'incorrect' ? 'wrong' : 'not marked'
  return `Check: ${c.prompt}\nHe answered: ${answerOf(c)} (${result})`
}

export function lessonText(
  view: { session: Session; messages: Message[]; checks: Check[] },
  maxChars = 24_000
): string {
  const { session, messages, checks } = view
  const head = [`Goal: ${session.goal}`]
  for (const st of session.probe?.strands ?? [])
    head.push(`Probe found, ${st.name}: solid on ${st.floor}; shaky at ${st.ceiling}`)
  if (session.plan?.length) head.push(`Plan: ${session.plan.map((n) => n.title).join(' → ')}`)
  const header = cut(head.join('\n'), Math.floor(maxChars / 3))

  const goalSeq = messages.find((m) => m.role === 'learner')?.seq
  const items: string[] = []
  for (const m of messages) {
    if (m.role === 'divider' || m.seq === goalSeq) continue
    if (m.markdown.trim()) {
      const label =
        m.role === 'teacher' ? 'Teacher' : m.role === 'note' ? 'Lesson summary' : 'He wrote'
      items.push(cut(`${label}: ${m.markdown.trim()}`, MAX_ITEM))
    }
    for (const c of checks.filter((k) => k.messageSeq === m.seq)) {
      const t = checkText(c)
      if (t) items.push(cut(t, MAX_ITEM))
    }
  }

  // Newest first until the budget runs out, then back into lesson order.
  let room = maxChars - header.length - 2
  const kept: string[] = []
  for (let i = items.length - 1; i >= 0; i--) {
    const cost = items[i].length + 2
    if (cost > room) break
    kept.unshift(items[i])
    room -= cost
  }
  return [header, ...kept].join('\n\n')
}
