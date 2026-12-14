/**
 * Flashcard rules: how a card is graded, which ideas become cards, and the line at the end of a
 * session. Pure, for tests.
 */
import type { ReviewVerdict } from '../review/schedule'

export type Grade = 'missed' | 'partly' | 'got'
export const GRADES: readonly Grade[] = ['missed', 'partly', 'got']

export const GRADE_VERDICT: Readonly<Record<Grade, ReviewVerdict>> = {
  missed: 'wrong',
  partly: 'partial',
  got: 'right'
}

const KEY_GRADE: Readonly<Record<string, Grade>> = { '1': 'missed', '2': 'partly', '3': 'got' }

export function gradeForKey(key: string): Grade | null {
  return KEY_GRADE[key] ?? null
}

/** Cards in one session. */
export const SESSION_MAX = 20

export interface CardIdea {
  id: number
  cue: string | null
  name: string | null
  text: string
  example: string | null
}

export interface FlashCard {
  id: number
  /** The question side: the cue, or the name until a cue is written. */
  front: string
  /** False while the name stands in for a cue. */
  cued: boolean
  name: string | null
  text: string
  example: string | null
}

/** An idea becomes a card if it has a cue or, failing that, a name. */
export function toCard(i: CardIdea): FlashCard | null {
  const cue = i.cue?.trim() ?? ''
  const name = i.name?.trim() ?? ''
  const front = cue || name
  if (!front) return null
  return { id: i.id, front, cued: cue !== '', name: i.name, text: i.text, example: i.example }
}

/** Cards for the ids in the order given, skipping unknown, repeated and frontless ideas. */
export function pickCards(
  ideas: ReadonlyMap<number, CardIdea>,
  order: readonly number[],
  max: number = SESSION_MAX
): FlashCard[] {
  const seen = new Set<number>()
  const cards: FlashCard[] = []
  for (const id of order) {
    if (cards.length >= max) break
    if (seen.has(id)) continue
    seen.add(id)
    const idea = ideas.get(id)
    const card = idea ? toCard(idea) : null
    if (card) cards.push(card)
  }
  return cards
}

/** From the graph: what is lit, else the selected idea and its neighbours. */
export function graphCardIds(
  o: {
    lit: readonly number[]
    selected: number | null
    links: ReadonlyArray<{ source: number; target: number }>
  },
  max: number = SESSION_MAX
): number[] {
  if (o.lit.length > 0) return o.lit.slice(0, max)
  const s = o.selected
  if (s === null) return []
  const near = new Set<number>()
  for (const l of o.links) {
    if (l.source === s) near.add(l.target)
    else if (l.target === s) near.add(l.source)
  }
  near.delete(s)
  return [s, ...[...near].sort((a, b) => a - b)].slice(0, max)
}

export interface CardResult {
  id: number
  label: string
  grade: Grade
  due: string | null
}

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

/** What was got, and the missed or partly known cards, which come back in a few days. */
export function sessionSummary(
  results: readonly CardResult[],
  today: string
): { got: number; total: number; soon: Array<{ id: number; label: string; days: number }> } {
  const counted = results.filter((r) => r.due !== null)
  return {
    got: counted.filter((r) => r.grade === 'got').length,
    total: counted.length,
    soon: counted
      .filter((r) => r.grade !== 'got')
      .map((r) => ({ id: r.id, label: r.label, days: daysBetween(today, r.due!) }))
  }
}
