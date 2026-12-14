/**
 * Reviews of fading ideas (final-version design §8): how many are fading, and starting a review —
 * a practice session marked as a review, on the most overdue ideas or on one idea from its card.
 * The caller starts the first turn.
 */
import { REVIEW_SIZE, reviewLine } from '../../core/review/schedule'
import type { Session } from '../../core/types'
import type { ReviewsRepo } from '../db/reviews-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import { tMain } from '../language/i18n'
import { reviewGoal } from '../../core/lesson/goals'

export class ReviewService {
  constructor(
    private readonly deps: {
      reviews: ReviewsRepo
      sessions: SessionsRepo
      /** His default persona, stored on each review so a later change of default leaves it be. */
      defaultPersona?: () => string
    }
  ) {}

  status(today: string): { count: number; minutes: number } {
    return reviewLine(this.deps.reviews.fading(today).length)
  }

  start(ids: number[] | undefined, today: string): Session {
    const targets = ids?.length
      ? [...new Set(ids.filter((id) => Number.isInteger(id)))].slice(0, REVIEW_SIZE)
      : this.deps.reviews.fading(today).slice(0, REVIEW_SIZE)
    if (!targets.length) throw new Error(tMain('main.app.review.nothing_fading'))
    const goal = reviewGoal(targets.length, tMain)
    const o = this.deps.sessions.lessonDefaults()
    return this.deps.sessions.createSession(goal, o.model, o.effort, 'practice', targets, {
      review: true,
      persona: this.deps.defaultPersona?.()
    })
  }
}
