import type { Session } from '../../../core/types'

/** Which lessons the sidebar lists: teaching lessons, practice sessions, or both. */
export type SessionFilter = 'teach' | 'practice' | 'all'

export const SESSION_FILTERS: readonly SessionFilter[] = ['teach', 'practice', 'all']

/** The lessons whose titles contain the search words (any case), of the chosen kind. */
export function filterSessions(
  sessions: Session[],
  query: string,
  filter: SessionFilter
): Session[] {
  const q = query.trim().toLowerCase()
  return sessions.filter(
    (s) =>
      (filter === 'all' || (filter === 'teach' ? s.kind !== 'practice' : s.kind === 'practice')) &&
      (!q || s.title.toLowerCase().includes(q))
  )
}

/** Archived chats apart from the rest (small fixes 2026-12-03), each list in its original order. */
export function splitArchived(sessions: Session[]): { active: Session[]; archived: Session[] } {
  const active: Session[] = []
  const archived: Session[] = []
  for (const s of sessions) (s.archivedAt ? archived : active).push(s)
  return { active, archived }
}

/** The chat Home offers to continue: the newest unfinished one that isn't archived (the list is
 * newest-updated first). */
export function resumeTarget(sessions: Session[]): Session | null {
  return sessions.find((s) => s.phase !== 'done' && !s.archivedAt) ?? null
}
