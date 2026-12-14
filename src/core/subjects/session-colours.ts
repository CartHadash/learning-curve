import { CATALOG } from './catalog'

/** Each lesson's subject colour (spec §7), for lessons with a confirmed subject tag. */
export function sessionColours(
  sessionIds: string[],
  confirmedSubject: (sessionId: string) => string | null
): Record<string, string> {
  const colour = new Map(CATALOG.map((s) => [s.id, s.colour]))
  const out: Record<string, string> = {}
  for (const id of sessionIds) {
    const c = colour.get(confirmedSubject(id) ?? '')
    if (c) out[id] = c
  }
  return out
}
