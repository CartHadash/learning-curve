/**
 * Tidying the graph into concepts (knowledge graph design 2026-12-02): Claude reads every idea and
 * says which ones become one general concept, with one example, an area and a tag. The reply is
 * checked whole: an unknown id, or an idea put in two concepts, rejects it, so nothing half-right
 * is applied. Ideas it doesn't name stay as they are.
 */
import { z } from 'zod'
import { cleanTag } from './areas'
import { tEn, type TFunction } from '../../shared/i18n'

export interface TidyConcept {
  text: string
  example: string | null
  area: string | null
  tag: string | null
  /** The ideas it replaces; the first one keeps its id. */
  from: number[]
}

/** What he sees before anything changes. */
export interface TidyPreview {
  concepts: TidyConcept[]
  /** How many ideas the graph has now. */
  before: number
}

const MIN_TEXT = 8
const MAX_TEXT = 280
const MAX_EXAMPLE = 300
const MAX_AREA = 40

const conceptShape = z.object({
  text: z.string(),
  example: z.string().nullish(),
  area: z.string().nullish(),
  tag: z.string().nullish(),
  from: z.array(z.number().int()).min(1)
})
const replyShape = z.object({ concepts: z.array(conceptShape) })

function jsonPart(raw: string): string {
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(raw)
  return (fenced ? fenced[1] : raw).trim()
}

export function parseTidy(
  raw: string,
  knownIds: Set<number>,
  t: TFunction = tEn
): { ok: true; value: TidyConcept[] } | { ok: false; error: string } {
  let data: unknown
  try {
    data = JSON.parse(jsonPart(raw))
  } catch {
    return { ok: false, error: t('main.engine.graph.tidy_reply.no_json') }
  }
  const parsed = replyShape.safeParse(data)
  if (!parsed.success) return { ok: false, error: t('main.engine.graph.tidy_reply.bad_shape') }
  if (!parsed.data.concepts.length)
    return { ok: false, error: t('main.engine.graph.tidy_reply.empty') }
  const used = new Set<number>()
  const value: TidyConcept[] = []
  for (const c of parsed.data.concepts) {
    const text = c.text.replace(/\s+/g, ' ').trim()
    if (text.length < MIN_TEXT || text.length > MAX_TEXT)
      return { ok: false, error: t('main.engine.graph.tidy_reply.concept_length') }
    const from = [...new Set(c.from)]
    for (const id of from) {
      if (!knownIds.has(id))
        return { ok: false, error: t('main.engine.graph.tidy_reply.unknown_idea') }
      if (used.has(id)) return { ok: false, error: t('main.engine.graph.tidy_reply.idea_twice') }
      used.add(id)
    }
    const example = (c.example ?? '').trim().slice(0, MAX_EXAMPLE).trim()
    const area = (c.area ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_AREA)
    value.push({ text, example: example || null, area: area || null, tag: cleanTag(c.tag), from })
  }
  return { ok: true, value }
}
