import { describe, expect, it } from 'vitest'
import {
  GRADE_VERDICT,
  SESSION_MAX,
  gradeForKey,
  graphCardIds,
  pickCards,
  sessionSummary,
  toCard,
  type CardIdea
} from '../../src/core/flashcards/cards'
import { nextReview } from '../../src/core/review/schedule'

const idea = (id: number, o: Partial<CardIdea> = {}): CardIdea => ({
  id,
  cue: null,
  name: null,
  text: `text ${id}`,
  example: null,
  ...o
})

describe('flashcard rules', () => {
  it('grades map onto the review verdicts', () => {
    expect(GRADE_VERDICT).toEqual({ missed: 'wrong', partly: 'partial', got: 'right' })
    const due = (g: 'missed' | 'partly' | 'got'): string =>
      nextReview(null, GRADE_VERDICT[g], '2026-12-05')!.due
    expect(due('got')).toBe('2026-12-19')
    expect(due('partly')).toBe('2026-12-08')
    expect(due('missed')).toBe('2026-12-08')
  })

  it('keys 1, 2 and 3 grade', () => {
    expect(gradeForKey('1')).toBe('missed')
    expect(gradeForKey('2')).toBe('partly')
    expect(gradeForKey('3')).toBe('got')
    for (const k of ['4', ' ', 'Enter', '']) expect(gradeForKey(k)).toBeNull()
  })

  it('the cue is the front, else the name', () => {
    const a = toCard(idea(1, { cue: '  Why?  x', name: 'N' }))
    expect(a).toMatchObject({ front: 'Why?  x', cued: true })
    expect(toCard(idea(2, { cue: '  ', name: 'Name' }))).toMatchObject({
      front: 'Name',
      cued: false
    })
    expect(toCard(idea(3, { cue: null, name: '  ' }))).toBeNull()
  })

  it('picks cards in the order given', () => {
    const ideas = new Map<number, CardIdea>([
      [1, idea(1, { name: 'a' })],
      [2, idea(2)],
      [3, idea(3, { cue: 'c' })]
    ])
    expect(pickCards(ideas, [3, 1, 3, 99, 2]).map((c) => c.id)).toEqual([3, 1])
  })

  it('stops at 20, counting only cards that have a front', () => {
    const ideas = new Map<number, CardIdea>()
    const order: number[] = []
    for (let id = 1; id <= 25; id++) {
      ideas.set(id, idea(id, id > 3 ? { name: `n${id}` } : {}))
      order.push(id)
    }
    const cards = pickCards(ideas, order)
    expect(cards).toHaveLength(SESSION_MAX)
    expect(cards[0].id).toBe(4)
  })

  it('the graph flips what is lit', () => {
    expect(graphCardIds({ lit: [5, 3], selected: 7, links: [] })).toEqual([5, 3])
  })

  it('else the selected idea and its neighbours', () => {
    const links = [
      { source: 7, target: 8 },
      { source: 9, target: 7 },
      { source: 8, target: 9 }
    ]
    expect(graphCardIds({ lit: [], selected: 7, links })).toEqual([7, 8, 9])
    expect(graphCardIds({ lit: [], selected: 7, links: [] })).toEqual([7])
    expect(graphCardIds({ lit: [], selected: null, links })).toEqual([])
    const lit = Array.from({ length: 30 }, (_, i) => i + 1)
    expect(graphCardIds({ lit, selected: null, links: [] })).toEqual(lit.slice(0, 20))
  })

  it('the summary counts what was got and lists what comes back soon', () => {
    const s = sessionSummary(
      [
        { id: 1, label: 'G', grade: 'got', due: '2026-12-19' },
        { id: 2, label: 'A', grade: 'missed', due: '2026-12-08' },
        { id: 3, label: 'B', grade: 'partly', due: '2026-12-08' },
        { id: 4, label: 'Z', grade: 'got', due: null }
      ],
      '2026-12-05'
    )
    expect(s).toEqual({
      got: 1,
      total: 3,
      soon: [
        { id: 2, label: 'A', days: 3 },
        { id: 3, label: 'B', days: 3 }
      ]
    })
  })
})
