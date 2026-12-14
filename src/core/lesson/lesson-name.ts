/**
 * What a lesson is called on home and in the sidebar (study tools design §1): the short name
 * Claude gave it with name_lesson, or, until then, the first sentence of his request, cut on a
 * word at about 60 characters.
 */
export function displayTitle(s: { title: string; shortTitle?: string | null }): string {
  if (s.shortTitle?.trim()) return s.shortTitle.trim()
  const first = (s.title.trim().split(/(?<=[.!?])\s+|\n/)[0] ?? '').replace(/[.!?]+$/, '')
  if (first.length <= 60) return first
  const cut = first.slice(0, 60)
  const space = cut.lastIndexOf(' ')
  return `${(space > 30 ? cut.slice(0, space) : cut).replace(/[,;:\s]+$/, '')}…`
}
