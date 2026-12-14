/**
 * Kin: ideas that are about the same thing, so the graph can draw them closer (his feedback
 * 2026-12-06: similar ideas sat far apart). Two ideas are kin when they share a tag (like
 * "numpy") or a lesson. Kin links pull gently and are never drawn.
 */

/** Each idea is joined to this many of its kin after it, in id order, so a big group stays small. */
const NEXT = 2

export function kinLinks(
  ideas: ReadonlyArray<{ id: number; tag?: string | null; sources: readonly string[] }>
): Array<{ source: number; target: number }> {
  const groups = new Map<string, number[]>()
  const add = (key: string, id: number): void => {
    const g = groups.get(key)
    if (g) g.push(id)
    else groups.set(key, [id])
  }
  for (const idea of ideas) {
    const tag = idea.tag?.trim().toLowerCase()
    if (tag) add(`tag:${tag}`, idea.id)
    for (const s of new Set(idea.sources)) add(`source:${s}`, idea.id)
  }
  const seen = new Set<string>()
  const out: Array<{ source: number; target: number }> = []
  for (const ids of groups.values()) {
    const sorted = [...new Set(ids)].sort((a, b) => a - b)
    sorted.forEach((a, i) => {
      for (const b of sorted.slice(i + 1, i + 1 + NEXT)) {
        const key = `${a}-${b}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ source: a, target: b })
      }
    })
  }
  return out
}
