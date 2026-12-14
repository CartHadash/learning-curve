import type { Db } from './connection'
import {
  dueOf,
  fadingIdeas,
  nextReview,
  type ReviewState,
  type ReviewVerdict
} from '../../core/review/schedule'

type Row = Record<string, unknown>

/** When each idea comes back for review (final-version design §8). */
export class ReviewsRepo {
  constructor(private readonly db: Db) {}

  states(): Map<number, ReviewState> {
    const rows = this.db
      .prepare(
        'SELECT proposition_id, interval_days, due, last_reviewed, last_verdict FROM idea_reviews'
      )
      .all() as Row[]
    return new Map(
      rows.map((r) => [
        r.proposition_id as number,
        {
          intervalDays: r.interval_days as number,
          due: r.due as string,
          lastReviewed: (r.last_reviewed as string | null) ?? null,
          lastVerdict: (r.last_verdict as string | null) ?? null
        }
      ])
    )
  }

  /** Reschedules the ideas after a verdict on them (ideas that no longer exist are skipped). */
  record(ids: number[], verdict: ReviewVerdict, today: string): void {
    const states = this.states()
    const write = this.db.prepare(
      `INSERT INTO idea_reviews (proposition_id, interval_days, due, last_reviewed, last_verdict)
       SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM propositions WHERE id = ?)
       ON CONFLICT(proposition_id) DO UPDATE SET interval_days = excluded.interval_days,
         due = excluded.due, last_reviewed = excluded.last_reviewed, last_verdict = excluded.last_verdict`
    )
    for (const id of new Set(ids)) {
      const next = nextReview(states.get(id) ?? null, verdict, today)
      if (next) write.run(id, next.intervalDays, next.due, next.lastReviewed, next.lastVerdict, id)
    }
  }

  /** Each idea's review day. */
  dues(): Map<number, string> {
    const states = this.states()
    const rows = this.db.prepare('SELECT id, created_at FROM propositions').all() as Row[]
    return new Map(
      rows.map((r) => [
        r.id as number,
        dueOf({ createdAt: r.created_at as string }, states.get(r.id as number))
      ])
    )
  }

  /** Ideas whose review day has passed, most overdue first. */
  fading(today: string): number[] {
    const ideas = (this.db.prepare('SELECT id, created_at FROM propositions').all() as Row[]).map(
      (r) => ({ id: r.id as number, createdAt: r.created_at as string })
    )
    return fadingIdeas(ideas, this.states(), today)
  }
}
