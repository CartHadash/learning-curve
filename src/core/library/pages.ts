/** Small pure helpers for reading PDFs page by page. */
import { looksPictured } from './pictures'

export interface PageText {
  page: number
  text: string
}

/** Splits pages 1…total into inclusive ranges of `size` pages, so a big book is read in chunks. */
export function pageChunks(total: number, size: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (let from = 1; from <= total; from += size) out.push([from, Math.min(total, from + size - 1)])
  return out
}

/** The helper prints one JSON object per page per line; anything else is ignored. */
export function parsePageLines(stdout: string): PageText[] {
  const out: PageText[] = []
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    try {
      const v = JSON.parse(line) as Partial<PageText>
      if (typeof v.page === 'number' && typeof v.text === 'string')
        out.push({ page: v.page, text: v.text })
    } catch {
      // a malformed line: skip it
    }
  }
  return out
}

/**
 * A page with next to no text, or only a title, is probably a picture of a page (a scan, a photo,
 * or a slide whose content is drawn) and needs text recognition (picture slides design §1).
 */
export function looksScanned(text: string): boolean {
  return looksPictured(text)
}
