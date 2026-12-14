/** Reading what the extractor returns, and comparing claims. */
import { z } from 'zod'

/**
 * A claim reduced to what makes it the same idea: lower case, single spaces, no spaces around
 * punctuation, no full stop at the end. "The normal is (a, b, c)." and "the normal is (a,b,c)"
 * are then equal.
 */
export function normaliseClaim(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*([^\p{L}\p{N}\s])\s*/gu, '$1')
    .replace(/\.+$/, '')
}

export interface NewIdea {
  /** Local to this reply ("p1"). */
  key: string
  /** A short heading for the idea, like "Views vs copies" (graph conciseness 2026-12-03). */
  name?: string
  text: string
  /** One short example of the concept. */
  example?: string
  /** The broad area it belongs to, by name. */
  area?: string
  tag?: string
}

export interface ExtractionResult {
  /** New ideas: general concepts, each with at most one example. */
  propositions: NewIdea[]
  /** Ideas already in the graph, by id, that the lesson taught again; may bring an example. */
  reuse: Array<{ key: string; id: number; name?: string; example?: string }>
  /** Reasoning steps, by the keys above. */
  chains: Array<{ premises: string[]; conclusion: string; note?: string }>
  /** Concepts the lesson pointed to but didn't teach, and what each builds on (keys above). */
  next: Array<{ name?: string; text: string; area?: string; tag?: string; after: string[] }>
  /** Suggested next ideas (by id) that this lesson has now taught. */
  learnedNext: number[]
}

/**
 * A lesson adds only the few concepts it really taught, each the size of a textbook section
 * (knowledge graph design 2026-12-02; section-sized since the small fixes of 2026-12-03).
 */
export const MAX_NEW_IDEAS = 4
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()
const MAX_REUSE = 40
const MAX_CHAINS = 20
const MAX_NEXT = 2
const MIN_CLAIM = 8
const MAX_CLAIM = 280
const MAX_EXAMPLE = 300
const MAX_AREA = 40
/** An idea's name: a heading of 1–4 words (graph conciseness 2026-12-03). */
export const MAX_NAME = 32
export const MAX_NAME_WORDS = 4
/** A chain's note: a few words on why one idea leads to the next. */
export const MAX_NOTE = 80
export const MAX_NOTE_WORDS = 8

const words = (s: string): number => s.split(' ').filter(Boolean).length

/** A name on one line, or undefined when it is empty or too long to be a heading. */
export function cleanName(raw: string | undefined): string | undefined {
  const name = oneLine(raw ?? '')
  if (!name || name.length > MAX_NAME || words(name) > MAX_NAME_WORDS) return undefined
  return name
}

/** A chain note on one line, or undefined when it is empty or longer than a short phrase. */
export function cleanNote(raw: string | undefined): string | undefined {
  const note = oneLine(raw ?? '')
  if (!note || note.length > MAX_NOTE || words(note) > MAX_NOTE_WORDS) return undefined
  return note
}

const ideaShape = z.object({
  key: z.string(),
  name: z.string().optional(),
  text: z.string(),
  example: z.string().optional(),
  area: z.string().optional(),
  tag: z.string().optional()
})
const reuseShape = z.object({
  key: z.string(),
  id: z.number().int(),
  name: z.string().optional(),
  example: z.string().optional()
})
const chainShape = z.object({
  premises: z.array(z.string()),
  conclusion: z.string(),
  note: z.string().optional()
})
const nextShape = z.object({
  name: z.string().optional(),
  text: z.string(),
  area: z.string().optional(),
  tag: z.string().optional(),
  after: z.array(z.string()).default([])
})
/** Lists are read item by item, so one malformed entry is dropped instead of the whole reply. */
const replyShape = z.object({
  propositions: z.array(z.unknown()).default([]),
  reuse: z.array(z.unknown()).default([]),
  chains: z.array(z.unknown()).default([]),
  next: z.array(z.unknown()).default([]),
  learnedNext: z.array(z.unknown()).default([])
})
const valid = <T>(shape: z.ZodType<T>, items: unknown[]): T[] =>
  items.flatMap((i) => {
    const r = shape.safeParse(i)
    return r.success ? [r.data] : []
  })

/** Optional text fields: trimmed and cut, left out when empty. */
function extras(
  f: { example?: string; area?: string; tag?: string },
  keep: Array<'example' | 'area' | 'tag'>
): { example?: string; area?: string; tag?: string } {
  const out: { example?: string; area?: string; tag?: string } = {}
  const ex = keep.includes('example') ? (f.example ?? '').trim().slice(0, MAX_EXAMPLE).trim() : ''
  const area = keep.includes('area') ? oneLine(f.area ?? '').slice(0, MAX_AREA) : ''
  const tag = keep.includes('tag') ? oneLine(f.tag ?? '') : ''
  if (ex) out.example = ex
  if (area) out.area = area
  if (tag) out.tag = tag
  return out
}

/** `{ name }` when the name is usable, else nothing. */
const named = (raw: string | undefined): { name?: string } => {
  const name = cleanName(raw)
  return name ? { name } : {}
}

/** The json inside the first fenced block, or the whole reply if there is no block. */
export function jsonPart(raw: string): string {
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(raw)
  return (fenced ? fenced[1] : raw).trim()
}

/**
 * Reads the extractor's reply, keeping only what can safely go into the graph: claims of a sane
 * length, reuses of ideas that exist, and chains whose parts are all known and that don't
 * conclude one of their own premises.
 */
export function parseExtraction(
  raw: string,
  knownIds: Set<number>,
  knownNextIds: Set<number> = new Set()
): { ok: true; value: ExtractionResult } | { ok: false; error: string } {
  let data: unknown
  try {
    data = JSON.parse(jsonPart(raw))
  } catch {
    return { ok: false, error: 'The reply had no readable json.' }
  }
  const parsed = replyShape.safeParse(data)
  if (!parsed.success) return { ok: false, error: 'The json was not in the expected shape.' }

  const seen = new Set<string>()
  const propositions: ExtractionResult['propositions'] = []
  for (const p of valid(ideaShape, parsed.data.propositions)) {
    const text = oneLine(p.text)
    if (text.length < MIN_CLAIM || text.length > MAX_CLAIM || seen.has(p.key)) continue
    seen.add(p.key)
    propositions.push({
      key: p.key,
      ...named(p.name),
      text,
      ...extras(p, ['example', 'area', 'tag'])
    })
    if (propositions.length === MAX_NEW_IDEAS) break
  }
  const reuse: ExtractionResult['reuse'] = []
  for (const r of valid(reuseShape, parsed.data.reuse)) {
    if (!knownIds.has(r.id) || seen.has(r.key)) continue
    seen.add(r.key)
    reuse.push({ key: r.key, id: r.id, ...named(r.name), ...extras(r, ['example']) })
    if (reuse.length === MAX_REUSE) break
  }
  const chains: ExtractionResult['chains'] = []
  for (const c of valid(chainShape, parsed.data.chains)) {
    const premises = [...new Set(c.premises)]
    if (!premises.length || premises.includes(c.conclusion)) continue
    if (![...premises, c.conclusion].every((k) => seen.has(k))) continue
    const note = cleanNote(c.note)
    chains.push(
      note ? { premises, conclusion: c.conclusion, note } : { premises, conclusion: c.conclusion }
    )
    if (chains.length === MAX_CHAINS) break
  }
  const next: ExtractionResult['next'] = []
  for (const n of valid(nextShape, parsed.data.next)) {
    const text = oneLine(n.text)
    if (text.length < MIN_CLAIM || text.length > MAX_CLAIM) continue
    next.push({
      ...named(n.name),
      text,
      after: [...new Set(n.after)].filter((k) => seen.has(k)),
      ...extras(n, ['area', 'tag'])
    })
    if (next.length === MAX_NEXT) break
  }
  const learnedNext = [
    ...new Set(
      parsed.data.learnedNext.filter(
        (x): x is number => typeof x === 'number' && knownNextIds.has(x)
      )
    )
  ]
  return { ok: true, value: { propositions, reuse, chains, next, learnedNext } }
}
