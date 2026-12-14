export type Group = 'Today' | 'This week' | 'Earlier'

/** Each heading's dictionary key (`app.sessions.groups.<key>`), so the screen can word it. */
export const GROUP_KEY = {
  Today: 'today',
  'This week': 'this_week',
  Earlier: 'earlier'
} as const satisfies Record<Group, string>

/** Which heading a lesson sits under, by when it was last touched. */
export function groupOf(iso: string, now: Date = new Date()): Group {
  const d = new Date(iso)
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (d >= startOfToday) return 'Today'
  const weekAgo = new Date(startOfToday)
  weekAgo.setDate(weekAgo.getDate() - 6)
  return d >= weekAgo ? 'This week' : 'Earlier'
}
