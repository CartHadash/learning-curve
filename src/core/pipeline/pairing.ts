/**
 * Markscheme pairing by file name: "Algebra pack - Markscheme.pdf" belongs to "Algebra pack.pdf".
 * A pair is made only when it is the one possible pair, so near names are left for him to match.
 */

/** Words at the end of a name (or "soluciones_" at its start) that mark a markscheme. */
const SCHEME_MARKERS: RegExp[] = [
  /\s*-\s*mark\s?scheme$/i,
  /[\s_]*mark\s?scheme$/i,
  /_(?:solutions|soluciones)$/i,
  /^soluciones_/i,
  /\s*\((?:solutions|soluciones|markscheme|mark scheme)\)$/i,
  /\s+ms$/i
]

/** The name without its extension and a trailing numeric id like ".1234". */
function stem(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/\.\d{4,}$/, '')
}

export function isSchemeName(name: string): boolean {
  const s = stem(name).trim()
  return SCHEME_MARKERS.some((m) => m.test(s))
}

/** A name reduced to what a paper and its scheme share. */
function normalise(name: string): string {
  let s = stem(name).trim()
  for (const m of SCHEME_MARKERS) s = s.replace(m, '')
  s = s.replace(/\s*\(\d{4}[A-Za-z]?\)$/, '')
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Pairs each markscheme with the single paper of the same name; names keep their extension. */
export function pairSchemes(names: string[]): Array<{ paper: string; scheme: string }> {
  const papers = new Map<string, string[]>()
  const schemes = new Map<string, string[]>()
  for (const n of names) {
    const into = isSchemeName(n) ? schemes : papers
    const key = normalise(n)
    if (!key) continue
    into.set(key, [...(into.get(key) ?? []), n])
  }
  const pairs: Array<{ paper: string; scheme: string }> = []
  for (const [key, s] of schemes) {
    const p = papers.get(key)
    if (s.length === 1 && p?.length === 1) pairs.push({ paper: p[0], scheme: s[0] })
  }
  return pairs
}
