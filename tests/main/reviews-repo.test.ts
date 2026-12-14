import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'

let db: Db
let reviews: ReviewsRepo

// Made-up ideas learned on given days (noon local time).
const idea = (id: number, day: string): void => {
  const at = new Date(`${day}T12:00:00`).toISOString()
  db.prepare(
    'INSERT INTO propositions (id, text, norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, `Idea ${id}`, `idea ${id}`, at, at)
}

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  reviews = new ReviewsRepo(db)
})

describe('ReviewsRepo', () => {
  it('lists fading ideas, most overdue first, and reschedules them', () => {
    idea(1, '2026-11-20')
    idea(2, '2026-12-01')
    idea(3, '2026-12-08')
    expect(reviews.fading('2026-12-10')).toEqual([1, 2])
    reviews.record([1], 'right', '2026-12-10')
    reviews.record([2], 'wrong', '2026-12-10')
    expect(reviews.states().get(1)).toMatchObject({ intervalDays: 14, due: '2026-12-24' })
    expect(reviews.states().get(2)).toMatchObject({ intervalDays: 3, due: '2026-12-13' })
    expect(reviews.fading('2026-12-14')).toEqual([2])
    reviews.record([2], 'skipped', '2026-12-14')
    expect(reviews.states().get(2)).toMatchObject({ due: '2026-12-13' })
  })

  it('a deleted idea drops out with its schedule', () => {
    idea(1, '2026-11-20')
    reviews.record([1], 'wrong', '2026-12-10')
    db.prepare('DELETE FROM propositions WHERE id = 1').run()
    expect(reviews.states().size).toBe(0)
    expect(reviews.fading('2026-12-20')).toEqual([])
    // Recording an idea that no longer exists is ignored.
    expect(() => reviews.record([1], 'right', '2026-12-20')).not.toThrow()
  })

  it('a review session reads back as a review', () => {
    const sessions = new SessionsRepo(db)
    const r = sessions.createSession(
      'Review of 2 fading ideas',
      'sonnet',
      'high',
      'practice',
      [1, 2],
      {
        review: true
      }
    )
    expect(sessions.getSession(r.id)!.review).toBe(true)
    expect(sessions.createSession('Vectors', 'sonnet').review).toBe(false)
  })
})
