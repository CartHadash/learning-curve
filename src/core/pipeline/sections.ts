/**
 * Splitting a file that is not questions (notes, slides, photos, handouts) into sections a lesson
 * can use: by its outline when it has one, else a slide or a photo each, else by the headings in
 * its text, else a few pages at a time. Every page lands in exactly one section.
 */
import type { OutlineEntry } from '../library/contents'

export interface Section {
  title: string
  from: number
  to: number
}

/** The most pages one section takes when no heading ends it sooner. */
export const SECTION_PAGES = 3
const TITLE_MAX = 120

/** The " 12 | " a text file's numbered lines start with. */
const LINE_NO = /^\s*\d+ \| ?/
const MARKDOWN = /^#{1,3}\s+(\S.*)$/
const NUMBERED = /^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+([A-ZА-ЯЁ][^.]{1,70})$/

const lines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.replace(LINE_NO, '').trim())
    .filter(Boolean)

const clip = (t: string): string => t.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)
const firstLine = (text: string): string => clip(lines(text)[0] ?? '')
const same = (a: string, b: string): boolean =>
  a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '')

/** The first heading on a page, if any. */
function heading(text: string): string | null {
  for (const l of lines(text)) {
    const md = MARKDOWN.exec(l)
    if (md) return clip(md[1])
    const n = NUMBERED.exec(l)
    if (n) return clip(`${n[1]} ${n[2]}`)
  }
  return null
}

export function splitSections(f: {
  pages: Array<{ page: number; text: string }>
  outline: OutlineEntry[]
  /** Each page is a unit of its own (a slide, a photo). */
  units: boolean
}): Section[] {
  const pages = [...f.pages].sort((a, b) => a.page - b.page)
  if (!pages.length) return []
  const last = pages[pages.length - 1].page
  const textOf = new Map(pages.map((p) => [p.page, p.text]))
  // Where sections start, with their titles; filled by the first rule that applies.
  const starts: Array<{ page: number; title: string; cut?: boolean }> = []

  const outline = [...f.outline]
    .filter((o) => o.page >= 1 && o.page <= last)
    .sort((a, b) => a.page - b.page)
  if (outline.length) {
    for (const o of outline) {
      if (starts.at(-1)?.page === o.page) continue
      starts.push({ page: o.page, title: clip(o.title) })
    }
  } else if (f.units) {
    for (const p of pages) starts.push({ page: p.page, title: firstLine(p.text) })
  } else {
    for (const p of pages) {
      const h = heading(p.text)
      if (h) starts.push({ page: p.page, title: h })
    }
    // Long runs without a heading (or a file with none) are cut every few pages.
    const cut: typeof starts = []
    const bounds = [...starts]
    if (!bounds.length || bounds[0].page > 1)
      bounds.unshift({ page: 1, title: firstLine(textOf.get(1) ?? '') })
    bounds.forEach((b, i) => {
      const end = (bounds[i + 1]?.page ?? last + 1) - 1
      for (let p = b.page; p <= end; p += SECTION_PAGES)
        cut.push({
          page: p,
          title: p === b.page ? b.title : firstLine(textOf.get(p) ?? ''),
          cut: p !== b.page
        })
    })
    starts.splice(0, starts.length, ...cut)
  }

  if (starts[0]?.page !== 1) starts.unshift({ page: 1, title: firstLine(textOf.get(1) ?? '') })
  const out: Section[] = []
  starts.forEach((s, i) => {
    const to = (starts[i + 1]?.page ?? last + 1) - 1
    const prev = out.at(-1)
    // A slide or outline entry carrying on the one before it (the same title) joins it.
    if (prev && !s.cut && s.title && same(prev.title, s.title)) prev.to = to
    else out.push({ title: s.title, from: s.page, to })
  })
  return out
}
