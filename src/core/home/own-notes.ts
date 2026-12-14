/**
 * His own margin notes on the start screen (start screen design 2026-12-04, goal 2): the most
 * overdue fading idea, the most frequent recurring mistake and the nearest deadline in the next
 * seven days, at most one of each, in that order.
 */
import { addDays } from '../review/schedule'

export type OwnNote =
  | { kind: 'fading'; ideaId: number; name: string; area: string | null }
  | { kind: 'mistake'; pattern: string; label: string; count: number }
  | { kind: 'deadline'; key: string; title: string; due: string; colour: string | null }

/** A deadline is a note from today up to six days ahead. */
const DEADLINE_DAYS = 7

export function pickOwnNotes(input: {
  /** Most overdue first. */
  fading: Array<{ id: number; name: string; area: string | null }>
  /** Most frequent first. */
  mistakes: Array<{ pattern: string; label: string; count: number }>
  deadlines: Array<{ key: string; title: string; due: string; subject: { colour: string } | null }>
  today: string
}): OwnNote[] {
  const notes: OwnNote[] = []
  const idea = input.fading[0]
  if (idea) notes.push({ kind: 'fading', ideaId: idea.id, name: idea.name, area: idea.area })
  const mistake = input.mistakes[0]
  if (mistake)
    notes.push({
      kind: 'mistake',
      pattern: mistake.pattern,
      label: mistake.label,
      count: mistake.count
    })
  const last = addDays(input.today, DEADLINE_DAYS - 1)
  const due = input.deadlines
    .filter((d) => d.due >= input.today && d.due <= last)
    .sort((a, b) => a.due.localeCompare(b.due))[0]
  if (due)
    notes.push({
      kind: 'deadline',
      key: due.key,
      title: due.title,
      due: due.due,
      colour: due.subject?.colour || null
    })
  return notes
}
