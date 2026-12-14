/** Gathers what he has been learning for the brief (teaching quality design §4). */
import { localDate, startOfDay } from '../../core/common/dates'
import {
  emptyLearningView,
  learningView,
  ideaName,
  type LearningView
} from '../../core/brief/learning'
import { addDays } from '../../core/review/schedule'
import type { GraphRepo } from '../db/graph-repo'
import type { ReviewsRepo } from '../db/reviews-repo'
import type { SessionsRepo } from '../db/sessions-repo'

export interface LearningDeps {
  graph: GraphRepo
  reviews: ReviewsRepo
  sessions: SessionsRepo
  examTools: () => boolean
}

export function readLearning(deps: LearningDeps, today: string): LearningView {
  const { graph } = deps
  const nameOf = (id: number): string | null => {
    const p = graph.get(id)
    return p ? ideaName(p) : null
  }
  // learnedBetween orders by created_at, id (oldest first); learningView keeps that order.
  const ideas = graph
    .learnedBetween(startOfDay(addDays(today, -7)), startOfDay(today))
    .flatMap((c) => {
      const name = nameOf(c.id)
      return name === null ? [] : [{ name, day: localDate(new Date(c.createdAt)) }]
    })
  const ids = deps.reviews.fading(today)
  const next = graph.nextIdeas(1)[0]
  return learningView({
    today,
    ideas,
    fading: {
      count: ids.length,
      names: ids.slice(0, 2).flatMap((id) => nameOf(id) ?? [])
    },
    lessons: deps.sessions.listActiveSessions(),
    nextIdea: next ? ideaName(next) : null,
    examTools: deps.examTools()
  })
}

/**
 * The learning view, or an empty one if reading it fails (a database error, say), so the brief
 * still goes out with the Today part instead of failing on every channel. The error is logged.
 */
export function readLearningOrEmpty(
  deps: LearningDeps,
  today: string,
  log: (message: string) => void = console.error
): LearningView {
  try {
    return readLearning(deps, today)
  } catch (e) {
    log(`Brief: could not read the learning view, sending without it: ${String(e)}`)
    let examTools = false
    try {
      examTools = deps.examTools()
    } catch {
      // The exam tools stay off when even the setting can't be read.
    }
    return emptyLearningView(examTools)
  }
}
