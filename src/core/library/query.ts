/** Pure helpers for the library index: what to (re)index, and safe search and page queries. */

export interface FoundFile {
  path: string
  size: number
  mtimeMs: number
}

export interface KnownFile extends FoundFile {
  status: 'pending' | 'indexed' | 'error'
}

/**
 * What one scan of a folder found, and the folders it could not read: an unplugged drive, an
 * iCloud folder that is offline, a folder macOS refused. Not being able to look is not the same as
 * the files being gone, so files under an unreadable folder are kept.
 */
export interface FolderScan {
  files: FoundFile[]
  unreadable: string[]
}

/**
 * New files, changed files (size or modified time differ) and files still waiting are indexed; an
 * unchanged file that failed is not retried until it changes. Files no longer found are removed,
 * except those under a folder that could not be read this time.
 */
export function diffLibrary(
  known: KnownFile[],
  found: FoundFile[],
  unreadable: string[] = []
): { toIndex: FoundFile[]; toRemove: string[] } {
  const byPath = new Map(known.map((k) => [k.path, k]))
  const toIndex = found.filter((f) => {
    const k = byPath.get(f.path)
    if (!k) return true
    if (k.size !== f.size || k.mtimeMs !== f.mtimeMs) return true
    return k.status === 'pending'
  })
  const present = new Set(found.map((f) => f.path))
  const unseen = (path: string): boolean =>
    unreadable.some((dir) => path === dir || path.startsWith(dir.endsWith('/') ? dir : dir + '/'))
  return {
    toIndex,
    toRemove: known.filter((k) => !present.has(k.path) && !unseen(k.path)).map((k) => k.path)
  }
}

/** British and American spellings of the same word: his textbooks are often American. */
const SPELLING_SWAPS: Array<[RegExp, string]> = [
  [/isation(s?)$/, 'ization$1'],
  [/ization(s?)$/, 'isation$1'],
  [/is(e|ed|es|ing)$/, 'iz$1'],
  [/iz(e|ed|es|ing)$/, 'is$1'],
  [/yse(d|s)?$/, 'yze$1'],
  [/yze(d|s)?$/, 'yse$1'],
  [/our(s?)$/, 'or$1'],
  [/([tb])re(s?)$/, '$1er$2']
]

function otherSpelling(word: string): string | null {
  if (word.length < 5) return null
  for (const [from, to] of SPELLING_SWAPS) if (from.test(word)) return word.replace(from, to)
  return null
}

/**
 * His (or Claude's) words as an FTS5 query: each word quoted, so operators and punctuation can't
 * break it, with its other spelling as an alternative, and the last word matched as a prefix. The
 * index stems words (porter), so "database" also finds "databases". Null if there are no words.
 */
export function ftsQuery(text: string): string | null {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  if (!words.length) return null
  return (
    words
      .map((w, i) => {
        const star = i === words.length - 1 ? '*' : ''
        const alt = otherSpelling(w)
        return alt ? `("${w}"${star} OR "${alt}"${star})` : `"${w}"${star}`
      })
      // FTS5 doesn't allow an implicit AND after a bracketed group, so it is always written out.
      .join(' AND ')
  )
}

/** "12", "12-14", "3, 7" → page numbers, at most `max` of them, in order. */
export function parsePageSpec(spec: string, max: number): number[] {
  const out: number[] = []
  for (const part of spec.split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part)
    if (!m) continue
    const from = Number(m[1])
    const to = m[2] ? Number(m[2]) : from
    for (let p = from; p <= to && out.length < max; p++) if (p >= 1 && !out.includes(p)) out.push(p)
  }
  return out
}

/**
 * A Spotlight query (for `mdfind`) for PDFs whose text has every word, as word prefixes, ignoring
 * case and accents. Only letters and digits get through, so the query can't be broken. Null if
 * there are no words.
 */
export function spotlightQuery(text: string): string | null {
  const words = (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 2)
  if (!words.length) return null
  return [
    // PDFs, and the Python files and notebooks the library also reads.
    '(kMDItemContentTypeTree == "com.adobe.pdf" || kMDItemFSName == "*.py"c || kMDItemFSName == "*.ipynb"c)',
    ...words.slice(0, 6).map((w) => {
      const alt = otherSpelling(w)
      const one = (x: string): string => `kMDItemTextContent == "${x}*"cdw`
      return alt ? `(${one(w)} || ${one(alt)})` : one(w)
    })
  ].join(' && ')
}
