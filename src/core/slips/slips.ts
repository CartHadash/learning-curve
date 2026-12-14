/**
 * The mistake log (2026-12-14): slips the tutor reports itself with note_slip, and replies he
 * marks as wrong. Kept only on his Mac; he can copy them as Markdown to give to a developer.
 */

export const SLIP_KINDS = ['misread', 'wrong', 'unclear', 'tool-failure'] as const
export type SlipKind = (typeof SLIP_KINDS)[number]
export type SlipSource = 'tutor' | 'learner'

/** Longest `what`, `fix` and learner note kept. */
export const SLIP_TEXT_MAX = 300
/** Longest part of the reply kept beside a slip. */
export const REPLY_EXCERPT_MAX = 600

export interface Slip {
  id: number
  at: string
  source: SlipSource
  kind: SlipKind
  what: string
  fix: string | null
  sessionId: string | null
  stepId: string | null
  model: string | null
  provider: string | null
  replyExcerpt: string | null
  /** The reply he marked (learner slips only). */
  messageId: string | null
}

/** A slip as the Settings list shows it: with the lesson's name (null once the lesson is deleted). */
export interface SlipRow extends Slip {
  lesson: string | null
}

/**
 * Part of a reply, at most `max` characters, cut on a word when it can: its end (where the tutor's
 * own correction usually is) or its start (a reply he marked, read from the top).
 */
export function replyExcerpt(text: string, from: 'start' | 'end', max = REPLY_EXCERPT_MAX): string {
  const t = text.trim()
  if (t.length <= max) return t
  if (from === 'start') {
    const cut = t.slice(0, max - 1)
    const space = cut.lastIndexOf(' ')
    return `${space > max - 40 ? cut.slice(0, space) : cut}…`
  }
  const cut = t.slice(t.length - (max - 1))
  const space = cut.indexOf(' ')
  return `…${space > 0 && space < 40 ? cut.slice(space + 1) : cut}`
}

/** One line of text, at most `max` characters. */
export function oneLine(text: string, max = SLIP_TEXT_MAX): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Labels for the Markdown copy, in his language. */
export interface SlipLabels {
  title: string
  tutor: string
  learner: string
  kind: Record<SlipKind, string>
  lesson: string
  noLesson: string
  model: string
  fix: string
  reply: string
  noNote: string
}

/** All slips as Markdown, newest first, for pasting to a developer. */
export function slipsMarkdown(slips: SlipRow[], l: SlipLabels): string {
  const out = [`# ${l.title}`, '']
  for (const s of slips) {
    const who = s.source === 'tutor' ? l.tutor : l.learner
    out.push(`## ${s.at.slice(0, 16).replace('T', ' ')} · ${who} · ${l.kind[s.kind]}`)
    out.push(`- ${l.lesson}: ${s.lesson ?? l.noLesson}${s.stepId ? ` (${s.stepId})` : ''}`)
    const model = [s.model, s.provider].filter(Boolean).join(', ')
    if (model) out.push(`- ${l.model}: ${model}`)
    out.push(`- ${s.what || l.noNote}`)
    if (s.fix) out.push(`- ${l.fix}: ${s.fix}`)
    if (s.replyExcerpt) {
      out.push('', `${l.reply}:`, '')
      out.push(...s.replyExcerpt.split('\n').map((line) => `> ${line}`))
    }
    out.push('')
  }
  return out.join('\n').trimEnd() + '\n'
}
