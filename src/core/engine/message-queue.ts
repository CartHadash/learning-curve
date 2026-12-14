/**
 * Free messages: what he types in the message box instead of (or as well as) answering a check.
 * Messages typed while Claude is still answering wait in a queue and go out together when the turn ends.
 */
import type { Check, PlanNode } from '../types'

export class MessageQueue {
  private readonly bySession = new Map<string, string[]>()

  enqueue(sessionId: string, text: string): void {
    const t = text.trim()
    if (!t) return
    const list = this.bySession.get(sessionId) ?? []
    list.push(t)
    this.bySession.set(sessionId, list)
  }

  list(sessionId: string): string[] {
    return [...(this.bySession.get(sessionId) ?? [])]
  }

  /** Removes and returns everything queued for this lesson as one message, or null if empty. */
  drain(sessionId: string): string | null {
    const list = this.bySession.get(sessionId)
    this.bySession.delete(sessionId)
    return list?.length ? list.join('\n\n') : null
  }
}

/** A free message as the next learner turn. `skipped` is the graded check he left unanswered, if any. */
export function formatMessageTurn(text: string, skipped: Check | null, photos = 0): string {
  const lines: string[] = []
  if (skipped)
    lines.push(
      `He set aside the question "${skipped.prompt}" without answering. Do not count it as wrong.`,
      ''
    )
  lines.push('Message from the learner:', text.trim() || '(no words, only photos)')
  if (photos > 0)
    lines.push(
      '',
      `He attached ${photos} photo${photos === 1 ? '' : 's'}, shown to you as pictures. Read them before you reply.`
    )
  lines.push('', 'Respond to it, then carry on with the lesson.')
  return lines.join('\n')
}

/** He picked a step on the lesson map: the next learner turn. `skipped` as in a free message. */
export function formatJumpTurn(
  step: Pick<PlanNode, 'id' | 'title'>,
  skipped: Check | null
): string {
  const lines: string[] = []
  if (skipped)
    lines.push(
      `He set aside the question "${skipped.prompt}" without answering. Do not count it as wrong.`,
      ''
    )
  lines.push(
    `On the lesson map he chose the step "${step.title}" (${step.id}) and wants to work on it now. Everything it builds on is done.`,
    'Call set_current_node with that id and teach it. The step he left is not finished: it stays on the plan, and you return to it and to the other steps left, in your own order, once this one has landed.'
  )
  return lines.join('\n')
}
