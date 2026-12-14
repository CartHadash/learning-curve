import type { ProgrammeKind } from '../profile/profile'
import type { CatalogSubject } from './catalog'

/** Lower case, "&" as "and", punctuation gone, and "maths"/"mathematics" the same word. */
const normalise = (s: string): string =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w === 'maths' || w === 'mathematics' || w === 'math' ? 'maths' : w))
    .join(' ')

const LEVEL_AT_END = /\s(hl|sl)$/

/** Splits "Maths AA HL" into the name and its level; an explicit level wins. */
function split(name: string, level: string | null): { name: string; level: string | null } {
  const n = normalise(name)
  const m = LEVEL_AT_END.exec(n)
  const own = level ? level.trim().toLowerCase() : null
  return { name: m ? n.slice(0, m.index) : n, level: own ?? (m ? m[1] : null) }
}

/** The built-in IB subject a subject he named is, or null. Only for an IB learner, and only when
 * name (or an alias) and level (HL or SL) both agree. */
export function matchTemplate(
  kind: ProgrammeKind | null,
  s: { name: string; level: string | null },
  catalog: readonly CatalogSubject[]
): CatalogSubject | null {
  if (kind !== 'ib') return null
  const want = split(s.name, s.level)
  if (!want.level) return null
  return (
    catalog.find((c) => {
      if (c.level.toLowerCase() !== want.level) return false
      return [c.name, ...c.aliases].some((n) => {
        const have = split(n, null)
        return have.name === want.name
      })
    }) ?? null
  )
}

/** A kebab-case id from name and level ("further-maths-a2"), numbered when already taken. */
export function subjectIdFor(
  name: string,
  level: string | null,
  taken: ReadonlySet<string>
): string {
  const base =
    [name, level ?? '']
      .join(' ')
      .toLowerCase()
      .replace(/&/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'subject'
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`
}
