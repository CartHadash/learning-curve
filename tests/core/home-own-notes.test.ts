import { describe, expect, it } from 'vitest'
import { pickOwnNotes } from '../../src/core/home/own-notes'

// Made-up data only.
const deadline = (
  key: string,
  due: string
): {
  key: string
  title: string
  due: string
  subject: { colour: string } | null
} => ({ key, title: `Essay ${key}`, due, subject: { colour: '#335577' } })

describe('pickOwnNotes', () => {
  it('takes one of each kind, fading then mistake then deadline', () => {
    const notes = pickOwnNotes({
      fading: [
        { id: 7, name: 'Chain rule', area: 'Calculus' },
        { id: 8, name: 'Product rule', area: null }
      ],
      mistakes: [
        { pattern: 'early-rounding', label: 'Rounding too early', count: 3 },
        { pattern: 'units', label: 'Missing units', count: 2 }
      ],
      deadlines: [deadline('a', '2026-12-06'), deadline('b', '2026-12-08')],
      today: '2026-12-04'
    })
    expect(notes).toEqual([
      { kind: 'fading', ideaId: 7, name: 'Chain rule', area: 'Calculus' },
      { kind: 'mistake', pattern: 'early-rounding', label: 'Rounding too early', count: 3 },
      { kind: 'deadline', key: 'a', title: 'Essay a', due: '2026-12-06', colour: '#335577' }
    ])
  })

  it('keeps a deadline six days away and drops one seven days away', () => {
    const at = (due: string): number =>
      pickOwnNotes({
        fading: [],
        mistakes: [],
        deadlines: [deadline('x', due)],
        today: '2026-12-04'
      }).length
    expect(at('2026-12-10')).toBe(1)
    expect(at('2026-12-11')).toBe(0)
    // A deadline already past is not a note.
    expect(at('2026-12-03')).toBe(0)
  })

  it('gives nothing when there is nothing', () => {
    expect(pickOwnNotes({ fading: [], mistakes: [], deadlines: [], today: '2026-12-04' })).toEqual(
      []
    )
  })

  it('gives a deadline without a subject no colour', () => {
    const [note] = pickOwnNotes({
      fading: [],
      mistakes: [],
      deadlines: [{ key: 'k', title: 'IA', due: '2026-12-05', subject: null }],
      today: '2026-12-04'
    })
    expect(note).toMatchObject({ kind: 'deadline', colour: null })
  })
})
