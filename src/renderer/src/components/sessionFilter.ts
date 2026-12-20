import type { Session } from '../../../core/types'

/** Which lessons the sidebar lists: teaching lessons, practice sessions, projects, or all. */
export type SessionFilter = 'teach' | 'practice' | 'project' | 'all'

export const SESSION_FILTERS: readonly SessionFilter[] = ['teach', 'practice', 'project', 'all']

/** Whether a session belongs to the filter: a project is a lesson with the flag, listed on its own. */
function inFilter(s: Session, filter: SessionFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'practice') return s.kind === 'practice'
  if (filter === 'project') return s.kind !== 'practice' && s.isProject === true
  return s.kind !== 'practice' && s.isProject !== true
}

/** The lessons whose titles contain the search words (any case), of the chosen kind. */
export function filterSessions(
  sessions: Session[],
  query: string,
  filter: SessionFilter
): Session[] {
  const q = query.trim().toLowerCase()
  return sessions.filter((s) => inFilter(s, filter) && (!q || s.title.toLowerCase().includes(q)))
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
