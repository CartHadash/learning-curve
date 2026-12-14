/**
 * Chapter maps for library files. A PDF's own bookmarks are best; many school PDFs have none, so
 * the map can also come from the printed contents page, whose page numbers are then matched to PDF
 * pages by finding each heading in the book (front matter makes the two differ).
 */

export interface OutlineEntry {
  title: string
  /** The PDF page (1-based), the numbering read_pages uses. */
  page: number
  /** 0 for a chapter, 1 for a section in it. */
  depth: number
}

export type OutlineSource = 'bookmarks' | 'contents'

interface PrintedEntry {
  title: string
  printed: number
  depth: number
}

/** "1.2 Big O notation . . . . 21" → title and printed page; lines that aren't entries are skipped. */
export function parseContentsLines(text: string): PrintedEntry[] {
  const out: PrintedEntry[] = []
  for (const raw of text.split('\n')) {
    const m = /^(.+?)[\s.·…_–-]+(\d{1,4})$/u.exec(raw.trim())
    if (!m) continue
    const title = m[1].replace(/^[^\p{L}\p{N}]+/u, '').trim()
    if (title.length > 120 || !/\p{L}{2,}/u.test(title)) continue
    // "1.2" or "A1.2" is a section inside chapter 1 or A1.
    out.push({ title, printed: Number(m[2]), depth: /^[A-Za-z]{0,2}\d+\.\d+/.test(title) ? 1 : 0 })
  }
  return out
}

const squash = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** The words of a heading without its numbering, as they would appear at the top of its page. */
const headingKey = (title: string): string =>
  squash(title.replace(/^(chapter|unit|topic|part)?\s*[A-Za-z]{0,2}\d[\d.]*\s*/i, ''))

/**
 * Looks for a printed contents page near the front, then works out the offset between printed and
 * PDF page numbers: each heading votes for the offsets at which it appears near the top of a page,
 * and the most common offset wins. If the headings can't be found, no map is better than a wrong one.
 */
export function findContents(
  getPage: (n: number) => string | undefined,
  totalPages: number
): OutlineEntry[] {
  let entries: PrintedEntry[] = []
  let lastContentsPage = 0
  for (let n = 1; n <= Math.min(30, totalPages); n++) {
    const text = getPage(n) ?? ''
    const found = parseContentsLines(text)
    const isStart = /\bcontents\b/i.test(text.slice(0, 200)) && found.length >= 3
    const continues = entries.length > 0 && n === lastContentsPage + 1 && found.length >= 3
    if (isStart || continues) {
      entries.push(...found)
      lastContentsPage = n
    } else if (entries.length) break
  }
  entries = entries.filter((e) => e.printed <= totalPages).slice(0, 120)
  if (entries.length < 3) return []

  const heads = new Map<number, string>()
  const head = (n: number): string => {
    let h = heads.get(n)
    if (h === undefined) heads.set(n, (h = squash((getPage(n) ?? '').slice(0, 300))))
    return h
  }
  const votes = new Map<number, number>()
  let voters = 0
  for (const e of entries) {
    const key = headingKey(e.title)
    if (key.length < 4) continue
    voters++
    for (let offset = -5; offset <= 80; offset++) {
      const n = e.printed + offset
      if (n <= lastContentsPage || n > totalPages) continue
      if (head(n).includes(key)) votes.set(offset, (votes.get(offset) ?? 0) + 1)
    }
  }
  let best = 0
  let bestVotes = 0
  for (const [offset, count] of votes)
    if (count > bestVotes || (count === bestVotes && offset < best))
      [best, bestVotes] = [offset, count]
  if (bestVotes < 2 || bestVotes < voters * 0.3) return []
  return entries
    .map((e) => ({ title: e.title, page: e.printed + best, depth: e.depth }))
    .filter((e) => e.page >= 1 && e.page <= totalPages)
}

/** "Algorithms › Big O notation": the chapter (and section) a page falls in, or null before the first. */
export function sectionFor(outline: OutlineEntry[], page: number): string | null {
  let chapter: OutlineEntry | null = null
  let section: OutlineEntry | null = null
  for (const e of outline) {
    if (e.page > page) continue
    if (e.depth === 0) {
      if (!chapter || e.page >= chapter.page) [chapter, section] = [e, null]
    } else if (chapter && e.page >= chapter.page && (!section || e.page >= section.page))
      section = e
  }
  const short = (t: string): string => (t.length > 60 ? `${t.slice(0, 59)}…` : t)
  if (!chapter) return null
  return section ? `${short(chapter.title)} › ${short(section.title)}` : short(chapter.title)
}

/** The chapter map as the teacher reads it (chapters only, if the full map would be very long). */
export function formatContents(
  name: string,
  outline: OutlineEntry[],
  source: OutlineSource | null
): string {
  if (!outline.length)
    return `${name} has no chapter map (no bookmarks and no printed contents page were found). Use search_library to find things in it.`
  const from = source === 'bookmarks' ? 'its bookmarks' : 'its printed contents page'
  const shown = outline.length > 150 ? outline.filter((e) => e.depth === 0) : outline
  return [
    `Chapter map of ${name} (from ${from}; page numbers are PDF pages, as read_pages uses):`,
    ...shown.map((e) => `${'  '.repeat(e.depth)}- ${e.title}: p. ${e.page}`)
  ].join('\n')
}
