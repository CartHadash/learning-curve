/**
 * The one-time naming of ideas already in the graph (graph conciseness 2026-12-03): reading
 * Haiku's reply, and checking a name he types himself.
 */
import { z } from 'zod'
import { cleanName, cleanNote, jsonPart } from './extraction'
import { tEn, type TFunction } from '../../shared/i18n'

export interface Names {
  ideas: Map<number, string>
  next: Map<number, string>
  /** Shorter notes for chains, by chain id. */
  notes: Map<number, string>
}

const named = z.object({ id: z.number().int(), name: z.string() })
const noted = z.object({ id: z.number().int(), note: z.string() })
const replyShape = z.object({
  ideas: z.array(z.unknown()).default([]),
  next: z.array(z.unknown()).default([]),
  notes: z.array(z.unknown()).default([])
})

/** Pairs of id and cleaned text for the ids asked about; anything else is left out. */
function pick<T extends { id: number }>(
  shape: z.ZodType<T>,
  items: unknown[],
  ids: Set<number>,
  clean: (t: T) => string | undefined
): Map<number, string> {
  const out = new Map<number, string>()
  for (const item of items) {
    const r = shape.safeParse(item)
    if (!r.success || !ids.has(r.data.id) || out.has(r.data.id)) continue
    const text = clean(r.data)
    if (text) out.set(r.data.id, text)
  }
  return out
}

/**
 * Reads the namer's reply: names for the ideas and next ideas asked about, and short notes for
 * the chains asked about. A name or note over the limits is dropped, never cut.
 */
export function parseNames(
  raw: string,
  ideaIds: Set<number>,
  nextIds: Set<number>,
  chainIds: Set<number>
): { ok: true; value: Names } | { ok: false; error: string } {
  let data: unknown
  try {
    data = JSON.parse(jsonPart(raw))
  } catch {
    return { ok: false, error: 'The reply had no readable json.' }
  }
  const parsed = replyShape.safeParse(data)
  if (!parsed.success) return { ok: false, error: 'The json was not in the expected shape.' }
  return {
    ok: true,
    value: {
      ideas: pick(named, parsed.data.ideas, ideaIds, (n) => cleanName(n.name)),
      next: pick(named, parsed.data.next, nextIds, (n) => cleanName(n.name)),
      notes: pick(noted, parsed.data.notes, chainIds, (n) => cleanNote(n.note))
    }
  }
}

/** A name he typed: null when he cleared it, or an error when it is too long for a heading. */
export function editedName(raw: string, t: TFunction = tEn): string | null {
  if (!raw.trim()) return null
  const name = cleanName(raw)
  if (!name) throw new Error(t('main.engine.graph.name_too_long'))
  return name
}
