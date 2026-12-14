/**
 * The library tool family: search_library, read_pages, book_contents and view_page read his
 * library index for one turn, within the turn's lookup budget.
 */
import type { SessionsRepo } from '../../db/sessions-repo'
import type { ToolResult, TurnImage } from '../model-backend'
import type { ValidatedCall } from '../../../core/engine/validate-tools'
import { formatPages, formatSearchResults, type Hit } from '../../../core/library/format'
import { parsePageSpec } from '../../../core/library/query'
import type { PageText } from '../../../core/library/pages'
import {
  formatContents,
  type OutlineEntry,
  type OutlineSource
} from '../../../core/library/contents'
import { isTextFile } from '../../../core/library/text-files'
import type { PageRef } from '../../../core/types'
import { ENOUGH_LOOKUPS, MAX_LIBRARY_CALLS, type LookupBudget } from './budget'

/** Page pictures per turn: each costs about as much as a photo. */
export const MAX_PAGE_VIEWS = 2
export const LIBRARY_TOOLS = new Set(['search_library', 'read_pages', 'book_contents', 'view_page'])

/** His library index (absent until it exists). */
export interface LibraryLookup {
  /** Searches the whole library, or only these files. */
  search(
    query: string,
    limit: number,
    fileIds?: number[]
  ): Promise<{ hits: Hit[]; unindexed: Array<{ fileId: number; name: string }> }>
  read(
    fileId: number,
    pages: number[]
  ): Promise<{ name: string; pages: Array<PageText & { scanned?: boolean }> } | null>
  contents(
    fileId: number
  ): { name: string; outline: OutlineEntry[]; source: OutlineSource | null } | null
  view(fileId: number, page: number): Promise<{ name: string; image: TurnImage } | null>
}

/** Answers the library tools for one turn. */
export function libraryAnswerer(ctx: {
  library: LibraryLookup | undefined
  repo: SessionsRepo
  sessionId: string
  budget: LookupBudget
  /** A card for him under this message, so he sees what the teacher is drawing on. */
  showPage: (fileId: number, page: number, kind: PageRef['kind']) => void
}): (call: ValidatedCall) => Promise<ToolResult> {
  const { repo, sessionId, budget, showPage } = ctx
  let pageViews = 0
  return async (call) => {
    const lib = ctx.library
    if (!lib)
      return {
        text: 'He has no library folders yet, so there is nothing to search. Carry on without it.'
      }
    if (++budget.calls > MAX_LIBRARY_CALLS) return { text: ENOUGH_LOOKUPS }
    const noFile = (file: number): ToolResult => ({
      text: `There is no file ${file} in his library; search again to get its number.`
    })
    switch (call.name) {
      case 'search_library': {
        const q = call.args.query
        const own = repo.listSources(sessionId).map((f) => f.fileId)
        if (!own.length) {
          const r = await lib.search(q, 8)
          return { text: formatSearchResults(q, r.hits, r.unindexed) }
        }
        // His lesson files first; the rest of his library only when they say little about it.
        const first = await lib.search(q, 8, own)
        const more = first.hits.length < 4 ? await lib.search(q, 8) : { hits: [], unindexed: [] }
        const seen = new Set(first.hits.map((h) => `${h.fileId}:${h.page}`))
        const hits = [
          ...first.hits,
          ...more.hits
            .filter((h) => !seen.has(`${h.fileId}:${h.page}`))
            .slice(0, 8 - first.hits.length)
        ]
        return { text: formatSearchResults(q, hits, more.unindexed, new Set(own)) }
      }
      case 'read_pages': {
        const pages = parsePageSpec(call.args.pages, 5)
        if (!pages.length) return { text: 'Give pages as "7", "7-9" or "7, 12".' }
        const found = await lib.read(call.args.file, pages)
        if (!found) return noFile(call.args.file)
        for (const p of found.pages) showPage(call.args.file, p.page, 'read')
        return { text: formatPages(found.name, found.pages) }
      }
      case 'book_contents': {
        const c = lib.contents(call.args.file)
        return c ? { text: formatContents(c.name, c.outline, c.source) } : noFile(call.args.file)
      }
      case 'view_page': {
        if (pageViews >= MAX_PAGE_VIEWS)
          return {
            text: 'You have looked at two pages this turn already. Teach from those, or use read_pages for text.'
          }
        const name = lib.contents(call.args.file)?.name
        if (name && isTextFile(name))
          return {
            text: `${name} is a code or text file, so it has no page to look at: read it with read_pages instead.`
          }
        const v = await lib.view(call.args.file, call.args.page)
        if (!v)
          return {
            text: `There is no page ${call.args.page} in file ${call.args.file} that can be shown; check the file number and page.`
          }
        pageViews++
        showPage(call.args.file, call.args.page, 'view')
        return { text: `${v.name}, page ${call.args.page}, as a picture.`, image: v.image }
      }
      default:
        throw new Error(`${call.name} is not a library tool`)
    }
  }
}
