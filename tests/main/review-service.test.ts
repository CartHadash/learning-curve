import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ReviewService } from '../../src/main/review/review-service'

let db: Db
let service: ReviewService
let sessions: SessionsRepo
const TODAY = '2026-12-10'

// Made-up ideas learned on given days.
const idea = (id: number, day: string): void => {
  const at = new Date(`${day}T12:00:00`).toISOString()
  db.prepare(
    'INSERT INTO propositions (id, text, norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, `Idea ${id}`, `idea ${id}`, at, at)
}

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  service = new ReviewService({ reviews: new ReviewsRepo(db), sessions })
})

describe('ReviewService', () => {
  it('counts what is fading, with about a minute an idea', () => {
    expect(service.status(TODAY)).toEqual({ count: 0, minutes: 0 })
    for (let i = 1; i <= 7; i++) idea(i, `2026-11-0${i}`)
    expect(service.status(TODAY)).toEqual({ count: 7, minutes: 5 })
  })

  it('starts a review of the five most overdue ideas', () => {
    for (let i = 1; i <= 7; i++) idea(i, `2026-11-0${i}`)
    const s = service.start(undefined, TODAY)
    expect(s).toMatchObject({ kind: 'practice', review: true, targets: [1, 2, 3, 4, 5] })
    expect(s.goal).toBe('Review of 5 fading ideas')
  })

  it("starts a one-idea review from an idea's card, and refuses when nothing is fading", () => {
    idea(1, '2026-12-08')
    expect(service.start([1], TODAY)).toMatchObject({ targets: [1], goal: 'Review of one idea' })
    expect(() => service.start(undefined, TODAY)).toThrow('Nothing is fading right now.')
  })
})

describe('reviews in his default persona (tutor personas 2026-12-03)', () => {
  it('a review is stored in his default persona, so changing the default later leaves it alone', () => {
    const db2 = openDatabase(':memory:')
    migrate(db2)
    const sessions2 = new SessionsRepo(db2)
    const reviews2 = new ReviewsRepo(db2)
    for (const id of [1, 2])
      db2
        .prepare(
          'INSERT INTO propositions (id, text, norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(id, `Idea ${id}`, `idea ${id}`, '2026-11-01T12:00:00Z', '2026-11-01T12:00:00Z')
    const s = new ReviewService({
      reviews: reviews2,
      sessions: sessions2,
      defaultPersona: () => 'exam-coach'
    }).start([1, 2], '2026-12-10')
    expect(s.persona).toBe('exam-coach')
  })
})

describe('ReviewService in Russian', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('names the review in Russian', () => {
    setMainI18n(makeI18n('ru'))
    for (let i = 1; i <= 7; i++) idea(i, `2026-11-0${i}`)
    expect(service.start(undefined, TODAY).goal).toBe('Повторение 5 угасающих идей')
  })
})
