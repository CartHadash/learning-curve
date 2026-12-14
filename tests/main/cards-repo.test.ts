import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { CardsRepo } from '../../src/main/db/cards-repo'
import { GraphRepo } from '../../src/main/db/graph-repo'

let db: Db
let cards: CardsRepo

function idea(text: string, createdAt: string): number {
  return Number(
    db
      .prepare('INSERT INTO propositions (text, norm, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(text, text.toLowerCase(), createdAt, createdAt).lastInsertRowid
  )
}

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  cards = new CardsRepo(db)
})

describe('CardsRepo', () => {
  it('uncued leaves out cued and already-offered ideas, is oldest first and honours limit', () => {
    const c = idea('c', '2026-11-03')
    const a = idea('a', '2026-11-01')
    const b = idea('b', '2026-11-02')
    const cued = idea('cued', '2026-10-01')
    const tried = idea('tried', '2026-10-02')
    cards.setCues(new Map([[cued, 'Q?']]))
    cards.markCueTried([tried])
    expect(cards.uncued(10).map((i) => i.id)).toEqual([a, b, c])
    expect(cards.uncued(2).map((i) => i.id)).toEqual([a, b])
    expect(cards.uncued(1)[0]).toEqual({ id: a, name: null, text: 'a' })
  })

  it("setCues ignores an id that isn't there", () => {
    const a = idea('a', '2026-11-01')
    cards.setCues(
      new Map([
        [a, 'Q?'],
        [999, 'Z?']
      ])
    )
    expect(cards.ideas([a, 999]).size).toBe(1)
    expect(cards.ideas([a]).get(a)!.cue).toBe('Q?')
  })

  it('ideas() returns cue, name, text and example by id and leaves out missing ids', () => {
    const a = idea('a', '2026-11-01')
    db.prepare("UPDATE propositions SET name = 'N', example = 'E', cue = 'Q?' WHERE id = ?").run(a)
    const got = cards.ideas([a, 999])
    expect([...got.keys()]).toEqual([a])
    expect(got.get(a)).toEqual({ id: a, cue: 'Q?', name: 'N', text: 'a', example: 'E' })
  })

  it('new wording through GraphRepo.updateProposition clears the cue', () => {
    const graph = new GraphRepo(db)
    const { id } = graph.addProposition('Old wording', { kind: 'session', sourceId: 's1' })
    cards.setCues(new Map([[id, 'Q?']]))
    graph.updateProposition(id, 'Completely new wording')
    expect(cards.ideas([id]).get(id)!.cue).toBeNull()
  })
})
