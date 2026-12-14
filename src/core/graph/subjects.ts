/**
 * Subjects on the graph (final-version design §7): each idea takes the subject of the lessons it
 * came from, and each subject gets a place in the field so its ideas gather into a neighbourhood.
 * Pure, for tests.
 */

/** The id used for ideas with no subject ("Other"). */
export const OTHER = ''

export function ideaSubjects(input: {
  ideas: Array<{ id: number; sources: string[] }>
  /** A lesson's subject (confirmed tag first). */
  sessionSubject: ReadonlyMap<string, string>
  /** The lessons that used a library file, oldest first. */
  fileSessions: ReadonlyMap<string, string[]>
}): Map<number, string | null> {
  const ofSource = (key: string): string | null => {
    const [kind, ...rest] = key.split(':')
    const id = rest.join(':')
    if (kind === 'session') return input.sessionSubject.get(id) ?? null
    if (kind === 'file') {
      for (const s of input.fileSessions.get(id) ?? []) {
        const subject = input.sessionSubject.get(s)
        if (subject) return subject
      }
    }
    return null
  }
  const out = new Map<number, string | null>()
  for (const idea of input.ideas) {
    let subject: string | null = null
    for (const key of idea.sources) {
      subject = ofSource(key)
      if (subject) break
    }
    out.set(idea.id, subject)
  }
  return out
}

const RING = 0.28

/**
 * One place per subject in a square field `world` wide: alone, in the middle; otherwise evenly on
 * a ring around it, biggest first starting at the top, and "Other" last.
 */
export function subjectAnchors(
  subjects: Array<{ id: string; count: number }>,
  world: number
): Map<string, { x: number; y: number }> {
  const c = world / 2
  const ordered = [...subjects].sort(
    (a, b) =>
      Number(a.id === OTHER) - Number(b.id === OTHER) ||
      b.count - a.count ||
      a.id.localeCompare(b.id)
  )
  const out = new Map<string, { x: number; y: number }>()
  if (ordered.length === 1) {
    out.set(ordered[0].id, { x: c, y: c })
    return out
  }
  const r = world * RING
  ordered.forEach((s, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / ordered.length
    out.set(s.id, { x: c + r * Math.cos(angle), y: c + r * Math.sin(angle) })
  })
  return out
}

/** A lesson's own colour on the graph when grouped by lesson: stable per key. */
export function lessonColour(key: string): string {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return `hsl(${h % 360}, 55%, 58%)`
}
