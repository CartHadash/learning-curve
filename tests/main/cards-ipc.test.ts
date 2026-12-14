import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { registerCardHandlers } from '../../src/main/cards/cards-ipc'
import { CardsRepo } from '../../src/main/db/cards-repo'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import type { FeatureName } from '../../src/core/usage/events'

const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)
let db: Db
let count: ReturnType<typeof vi.fn<(f: FeatureName) => void>>

function idea(name: string | null, createdAt: string): number {
  return Number(
    db
      .prepare(
        'INSERT INTO propositions (text, norm, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(`text ${createdAt} ${name}`, `n ${createdAt} ${name}`, name, createdAt, createdAt)
      .lastInsertRowid
  )
}

beforeEach(() => {
  handlers.clear()
  db = openDatabase(':memory:')
  migrate(db)
  count = vi.fn()
  registerCardHandlers({
    cards: new CardsRepo(db),
    reviews: new ReviewsRepo(db),
    today: () => '2026-12-05',
    count
  })
})

describe('cards IPC', () => {
  it('lists due ideas, most overdue first', async () => {
    const newer = idea('Newer', '2026-11-20')
    const older = idea('Older', '2026-11-01')
    idea('Today', '2026-12-05')
    idea(null, '2026-11-02')
    const list = (await call('cards:list', {})) as Array<{ id: number }>
    expect(list.map((c) => c.id)).toEqual([older, newer])
  })

  it('lists the ids asked for, in their order', async () => {
    const a = idea('A', '2026-12-05')
    const b = idea('B', '2026-12-05')
    const list = (await call('cards:list', { ids: [b, a, b, 999] })) as Array<{ id: number }>
    expect(list.map((c) => c.id)).toEqual([b, a])
  })

  it('counts a session only when it has cards', async () => {
    await call('cards:list', { ids: [999] })
    expect(count).not.toHaveBeenCalled()
    const a = idea('A', '2026-12-05')
    await call('cards:list', { ids: [a] })
    expect(count).toHaveBeenCalledTimes(1)
    expect(count).toHaveBeenCalledWith('flashcards-started')
  })

  it('Partly comes back in 3 days', async () => {
    const a = idea('A', '2026-12-05')
    expect(await call('cards:grade', { id: a, grade: 'partly' })).toEqual({ due: '2026-12-08' })
    const r = db
      .prepare('SELECT last_verdict AS v FROM idea_reviews WHERE proposition_id = ?')
      .get(a) as { v: string }
    expect(r.v).toBe('partial')
  })

  it('Got it doubles the gap', async () => {
    const a = idea('A', '2026-12-05')
    expect(await call('cards:grade', { id: a, grade: 'got' })).toEqual({ due: '2026-12-19' })
  })

  it("refuses a grade it doesn't know", async () => {
    const a = idea('A', '2026-12-05')
    await expect(call('cards:grade', { id: a, grade: 'maybe' })).rejects.toThrow()
    await expect(call('cards:grade', { id: 1.5, grade: 'got' })).rejects.toThrow()
  })

  it('a deleted idea is not graded', async () => {
    expect(await call('cards:grade', { id: 999, grade: 'got' })).toBeNull()
    const n = db.prepare('SELECT count(*) AS n FROM idea_reviews').get() as { n: number }
    expect(n.n).toBe(0)
  })
})
