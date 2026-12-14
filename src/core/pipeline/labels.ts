/**
 * Topic labels for questions: what is sent (short snippets in batches) and how a reply is read.
 */

/** One thing to label: a question, or a group of questions sharing a topic hint. */
export interface LabelItem {
  id: string
  /** At most SNIPPET_MAX characters leave the Mac per item. */
  snippet: string
}

export interface TopicRef {
  code: string
  name: string
}

export const SNIPPET_MAX = 600
export const BATCH_SIZE = 40

/** "q12 = SL1.3", possibly as a list item. */
const LINE = /^[\s*-]*([A-Za-z0-9_.-]+)\s*[=:]\s*(\S+?)[.,;]?\s*$/gm
const OBJECT = /\{[^{}]*\}/g

/** Reads a labeller's reply: each known id with a known topic code. Anything else (unknown ids or
 * codes, "none", prose) is left out, so those questions stay unlabelled. */
export function parseLabels(reply: string, ids: string[], codes: string[]): Map<string, string> {
  const knownIds = new Set(ids)
  const byLower = new Map(codes.map((c) => [c.toLowerCase(), c]))
  const out = new Map<string, string>()
  const take = (id: unknown, code: unknown): void => {
    if (typeof id !== 'string' || typeof code !== 'string') return
    const c = byLower.get(code.trim().toLowerCase())
    if (knownIds.has(id.trim()) && c && !out.has(id.trim())) out.set(id.trim(), c)
  }
  for (const m of reply.matchAll(OBJECT)) {
    try {
      const o = JSON.parse(m[0]) as Record<string, unknown>
      take(o.id, o.topic ?? o.code)
    } catch {
      // Not JSON: the line reader below may still find it.
    }
  }
  for (const m of reply.matchAll(LINE)) take(m[1], m[2])
  return out
}

export function batchItems(items: LabelItem[], size = BATCH_SIZE): LabelItem[][] {
  const out: LabelItem[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** What labelling these items would send: requests and characters of question text. */
export function estimate(items: LabelItem[]): { requests: number; chars: number } {
  return {
    requests: batchItems(items).length,
    chars: items.reduce((n, i) => n + Math.min(i.snippet.length, SNIPPET_MAX), 0)
  }
}
