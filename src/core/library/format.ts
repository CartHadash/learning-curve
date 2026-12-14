/** How library results are written for the teacher: compact, with what it needs to cite and read on. */
import { isTextFile } from './text-files'
import type { PageText } from './pages'

/** At most this much page text per read_pages call (about 6,000 tokens). */
export const MAX_PAGE_CHARS = 24_000

export interface Hit {
  fileId: number
  name: string
  path: string
  page: number
  snippet: string
  /** The chapter (and section) the page is in, from the file's chapter map. */
  section?: string | null
}

export function formatSearchResults(
  query: string,
  hits: Hit[],
  unindexed: Array<{ fileId: number; name: string }> = [],
  /** Files attached to this lesson: their hits come first, under their own heading. */
  lessonFiles?: Set<number>
): string {
  const notYet = unindexed.length
    ? [
        '',
        `Not indexed yet, but Spotlight says these mention it (no page numbers; read_pages still works on them): ${unindexed.map((f) => `file ${f.fileId}, ${f.name}`).join('; ')}.`
      ]
    : []
  if (!hits.length)
    return [
      `Nothing in his library's index matched "${query}". Try other words, or carry on without it.`,
      ...notYet
    ].join('\n')
  const line = (h: Hit): string =>
    `- file ${h.fileId}, ${h.name}, p. ${h.page}${h.section ? ` (${h.section})` : ''}: ${h.snippet}`
  let lines = hits.map(line)
  if (lessonFiles?.size) {
    const own = hits.filter((h) => lessonFiles.has(h.fileId))
    const rest = hits.filter((h) => !lessonFiles.has(h.fileId))
    lines = [
      "In this lesson's files:",
      ...(own.length ? own.map(line) : ['- nothing']),
      ...(rest.length ? ['Elsewhere in his library:', ...rest.map(line)] : [])
    ]
  }
  return [
    `Best matches in his library for "${query}" (matched words in «»):`,
    ...lines,
    ...notYet,
    '',
    'To read a page in full, call read_pages with the file number and pages, e.g. "7" or "7-8".'
  ].join('\n')
}

export function formatPages(name: string, pages: Array<PageText & { scanned?: boolean }>): string {
  if (!pages.length)
    return isTextFile(name)
      ? `Those parts of ${name} have no text: the file is shorter than that.`
      : `Those pages of ${name} have no text. If they matter, view_page shows you one as a picture.`
  const parts: string[] = []
  let used = 0
  for (const p of pages) {
    const room = MAX_PAGE_CHARS - used
    if (room <= 0) {
      parts.push(`(Cut off here to keep it short; read page ${p.page} on its own if you need it.)`)
      break
    }
    const text = p.text.trim()
    const body = text.length > room ? `${text.slice(0, room)}… (cut off)` : text
    const scan = p.scanned
      ? ' (read from a scan by text recognition; a few words may be misread)'
      : ''
    parts.push(`--- ${name}, page ${p.page}${scan} ---\n${body}`)
    used += body.length
  }
  return parts.join('\n\n')
}
