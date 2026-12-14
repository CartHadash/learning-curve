/**
 * The graph as the Graph tab draws it (final-version design §7): the drawn ideas and links, each
 * idea's subject, and the subjects with their names and colours, biggest first, "Other" last.
 */
import type { GraphMapData, MapSubject } from '../../core/graph/types'
import { OTHER, ideaSubjects } from '../../core/graph/subjects'
import type { GraphRepo } from '../db/graph-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { ReviewsRepo } from '../db/reviews-repo'
import { isClearlyOverdue, isFading } from '../../core/review/schedule'
import { tMain } from '../language/i18n'
import type { MapIdea } from '../../core/graph/types'

/** Far enough ahead to take every idea learned since a moment. */
const END_OF_TIME = '9999-12-31T23:59:59.999Z'

/**
 * Each idea's last active day (learned or reviewed, whichever is later) and whether it is new
 * since he last opened the graph (living graph design 2026-12-04, goals 8 and 10).
 */
function withFreshness<I extends MapIdea>(
  ideas: I[],
  deps: { graph: GraphRepo; reviews?: ReviewsRepo; seenAt?: string | null }
): I[] {
  const states = deps.reviews?.states()
  const fresh = deps.seenAt
    ? new Set(deps.graph.createdBetween(deps.seenAt, END_OF_TIME).map((r) => r.id))
    : null
  return ideas.map((i) => {
    const reviewed = states?.get(i.id)?.lastReviewed ?? null
    const active = reviewed && (!i.active || reviewed > i.active) ? reviewed : i.active
    return { ...i, active, fresh: fresh?.has(i.id) ?? false }
  })
}

export function graphMapWithSubjects(deps: {
  graph: GraphRepo
  subjects: SubjectsRepo
  sessions: SessionsRepo
  /** With these, each idea says whether it is fading and when it is due (part 4). */
  reviews?: ReviewsRepo
  today?: string
  /** When he last opened the graph (ISO); ideas learned since are fresh. */
  seenAt?: string | null
}): GraphMapData {
  const map = deps.graph.map()
  const of = ideaSubjects({
    ideas: map.ideas,
    sessionSubject: deps.subjects.sessionSubjects(),
    fileSessions: deps.sessions.fileSessions()
  })
  const dues = deps.reviews && deps.today ? deps.reviews.dues() : null
  const ideas = withFreshness(
    map.ideas.map((i) => {
      const due = dues?.get(i.id)
      return {
        ...i,
        subjectId: of.get(i.id) ?? null,
        ...(due && deps.today ? { due, fading: isFading(due, deps.today) } : {})
      }
    }),
    deps
  )
  const counts = new Map<string, number>()
  for (const i of ideas)
    counts.set(i.subjectId ?? OTHER, (counts.get(i.subjectId ?? OTHER) ?? 0) + 1)
  const subjects: MapSubject[] = [...counts.entries()]
    .map(([id, count]) => {
      if (id === OTHER) return { id, name: tMain('main.app.graph.other'), colour: '', count }
      const s = deps.subjects.subject(id)
      const name = !s ? id : s.level === 'HL' || s.level === 'SL' ? `${s.name} ${s.level}` : s.name
      return { id, name, colour: s?.colour ?? '', count }
    })
    .sort(
      (a, b) =>
        Number(a.id === OTHER) - Number(b.id === OTHER) ||
        b.count - a.count ||
        a.name.localeCompare(b.name)
    )
  return { ...map, ideas, subjects }
}

/**
 * The graph as the Graph tab draws it since the knowledge graph design (2026-12-02): grouped and
 * coloured by area, with Unsorted last; each idea says whether it is due for review (fading) and
 * whether it is clearly overdue (drawn faint). Subjects stay off the graph.
 */
export function graphMapWithAreas(deps: {
  graph: GraphRepo
  reviews?: ReviewsRepo
  today?: string
  /** When he last opened the graph (ISO); ideas learned since are fresh. */
  seenAt?: string | null
}): GraphMapData {
  const map = deps.graph.map()
  const dues = deps.reviews && deps.today ? deps.reviews.dues() : null
  const states = deps.reviews && deps.today ? deps.reviews.states() : null
  const today = deps.today
  const ideas = withFreshness(
    map.ideas.map((i) => {
      const due = dues?.get(i.id)
      if (!due || !today) return i
      const interval = states?.get(i.id)?.intervalDays ?? 7
      return {
        ...i,
        due,
        fading: isFading(due, today),
        dim: isClearlyOverdue(due, interval, today)
      }
    }),
    deps
  )
  const known = new Map(deps.graph.areas().map((a) => [String(a.id), a]))
  const counts = new Map<string, number>()
  for (const i of ideas) counts.set(i.areaId ?? OTHER, (counts.get(i.areaId ?? OTHER) ?? 0) + 1)
  const areas: MapSubject[] = [...counts.entries()]
    .map(([id, count]) => {
      const a = known.get(id)
      return a
        ? { id, name: a.name, colour: a.colour, count }
        : { id: OTHER, name: tMain('main.app.graph.unsorted'), colour: '', count }
    })
    .sort(
      (a, b) =>
        Number(a.id === OTHER) - Number(b.id === OTHER) ||
        b.count - a.count ||
        a.name.localeCompare(b.name)
    )
  return { ...map, ideas, areas }
}
