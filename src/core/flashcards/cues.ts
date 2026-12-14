/** The rules for a flashcard's cue (the question on its front), and reading the writer's reply. */
import { z } from 'zod'
import { jsonPart } from '../graph/extraction'

export const CUE_MIN = 8
export const CUE_MAX = 140

const STOP = new Set(
  (
    'the and for with what when which does that this from into your about also only are was were ' +
    'has have had you can how why who whom its their there then than but not all any out one ' +
    'что как это для или при если чем где когда почему какой какая какие его она они был была ' +
    'были есть нет так уже ещё тоже только'
  ).split(' ')
)

/** Lower-case words of 3+ letters or digits (Unicode), minus common English and Russian words. */
export function keyWords(s: string): Set<string> {
  const out = new Set<string>()
  for (const w of s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []) if (!STOP.has(w)) out.add(w)
  return out
}

const QUOTES: Array<[string, string]> = [
  ['"', '"'],
  ["'", "'"],
  ['\u201c', '\u201d'],
  ['\u2018', '\u2019'],
  ['\u201e', '\u201c'],
  ['\u00ab', '\u00bb']
]

/** One pair of wrapping quotes removed, also when it closes just before the final "?". */
function unquote(cue: string): string {
  for (const [open, close] of QUOTES) {
    if (!cue.startsWith(open)) continue
    const bare = cue.endsWith(close) && cue.length >= 2
    const beforeMark = cue.endsWith(`${close}?`) && cue.length >= 3
    if (!bare && !beforeMark) continue
    const inner = cue.slice(1, bare ? -1 : -2)
    if (open === close && inner.includes(open)) continue
    return (inner.trim() + (bare ? '' : '?')).trim()
  }
  return cue
}

/** A crude stem for Cyrillic words only (over 5 letters cut to 5), so Russian endings do not hide a match. */
const stem = (w: string): string =>
  w.length > 5 && /\p{Script=Cyrillic}/u.test(w) ? w.slice(0, 5) : w

const EDGE =
  /^[\s,.;:?!"'\u201c\u201d\u2018\u2019\u201e\u00ab\u00bb]+|[\s,.;:?!"'\u201c\u201d\u2018\u2019\u201e\u00ab\u00bb]+$/gu

/** Tokens that mix letters or digits with symbols, such as x^n, len(a) or a[i]. */
function symbolTokens(s: string): string[] {
  return s
    .split(/\s+/)
    .map((t) => t.replace(EDGE, ''))
    .filter((t) => /[\p{L}\p{N}]/u.test(t) && /[^\p{L}\p{N}]/u.test(t))
}

/** What a cue must not lean on: stemmed key words plus symbol tokens. */
function keySet(s: string): Set<string> {
  const out = new Set<string>()
  for (const w of keyWords(s)) out.add(stem(w))
  for (const t of symbolTokens(s)) out.add(t)
  return out
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** A usable cue for this idea, cleaned, or null. */
export function cleanCue(raw: string, idea: { name: string | null; text: string }): string | null {
  let cue = squash(raw)
  cue = unquote(cue)
  if (cue.length < CUE_MIN || cue.length > CUE_MAX || !cue.endsWith('?')) return null
  const name = keySet(idea.name ?? '')
  const key = [...keySet(idea.text)].filter((w) => !name.has(w))
  // A statement made only of the idea's name may be named by the cue.
  const statement = squash(idea.text).toLowerCase()
  if (key.length > 0 && statement && cue.toLowerCase().includes(statement)) return null
  if (key.length >= 2) {
    const inCue = keySet(cue)
    if (key.filter((w) => inCue.has(w)).length / key.length > 0.5) return null
  }
  return cue
}

const replyShape = z.object({ cues: z.array(z.unknown()).default([]) })
const idShape = z.union([
  z.number().int(),
  z
    .string()
    .trim()
    .regex(/^-?\d+$/)
    .transform(Number)
])
const cueShape = z.object({ id: idShape, cue: z.string() })

/** The reply as json: the fenced block if any, else from the first "{" to the last "}". */
function readJson(raw: string): unknown {
  try {
    return JSON.parse(jsonPart(raw))
  } catch {
    const a = raw.indexOf('{')
    const b = raw.lastIndexOf('}')
    if (a < 0 || b <= a) throw new Error('no json')
    return JSON.parse(raw.slice(a, b + 1))
  }
}

export function parseCues(
  raw: string,
  asked: ReadonlyMap<number, { name: string | null; text: string }>
): { ok: true; value: Map<number, string> } | { ok: false; error: string } {
  let data: unknown
  try {
    data = readJson(raw)
  } catch {
    return { ok: false, error: 'The reply had no readable json.' }
  }
  const parsed = replyShape.safeParse(data)
  if (!parsed.success) return { ok: false, error: 'The json was not in the expected shape.' }
  const seen = new Set<number>()
  const value = new Map<number, string>()
  for (const item of parsed.data.cues) {
    const r = cueShape.safeParse(item)
    if (!r.success) continue
    const idea = asked.get(r.data.id)
    if (!idea || seen.has(r.data.id)) continue
    seen.add(r.data.id)
    const cue = cleanCue(r.data.cue, idea)
    if (cue) value.set(r.data.id, cue)
  }
  return { ok: true, value }
}
