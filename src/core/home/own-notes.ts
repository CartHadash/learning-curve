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

/**
 * The key a thrown-away note is remembered by (his pick, 2026-12-17: gone for good). A mistake
 * comes back once he makes it again (its count changes), a deadline if its date moves; a fading
 * idea stays away.
 */
export function throwKey(note: OwnNote): string {
  if (note.kind === 'fading') return `fading:${note.ideaId}`
  if (note.kind === 'mistake') return `mistake:${note.pattern}:${note.count}`
  return `deadline:${note.key}:${note.due}`
}

/** A start-screen question's key: its title, so the same question in another language is another. */
export const questionKey = (title: string): string => `q:${title}`

/** At most this many thrown keys are kept, the oldest dropped first. */
export const THROWN_MAX = 500

/** The thrown keys stored in settings; anything malformed reads as none. */
export function readThrown(raw: string | null): string[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

/** Whether `key` could be a thrown note's key: one of the four kinds, and not absurdly long. */
export const isThrowKey = (key: unknown): key is string =>
  typeof key === 'string' && key.length <= 300 && /^(q|fading|mistake|deadline):./.test(key)

/**
 * `list` with `key` added last (once). Questions and his own notes are each trimmed to THROWN_MAX,
 * oldest first, so the many keys a recurring mistake leaves never push thrown questions out.
 */
export function addThrown(list: readonly string[], key: string): string[] {
  const all = [...list.filter((k) => k !== key), key]
  const isQ = (k: string): boolean => k.startsWith('q:')
  const keep = new Set([
    ...all.filter(isQ).slice(-THROWN_MAX),
    ...all.filter((k) => !isQ(k)).slice(-THROWN_MAX)
  ])
  return all.filter((k) => keep.has(k))
}
