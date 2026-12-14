/**
 * The check on a retyped past question: a retype that drops or changes a number from the page,
 * or whose part marks don't add up to the question's, is not trusted, and the question is shown
 * as a picture of the page instead.
 */
import type { PastQuestion, QuestionCrop, QuestionPart } from '../papers/types'

/** The printed heading ("3. [Maximum mark: 7]") and part marks ("[2]") carry no question data. */
const HEADING = /^\s*\d+\s*\.?\s*\[\s*maximum\s+mark\s*:\s*\d+\s*\]/i
const PRINTED_MARKS = /\[\s*\d+\s*\]/g

/** The numbers in a text, as written ("12", "0.5"), with thousands commas taken out. */
function numbers(text: string): Set<string> {
  const plain = text.replace(/(\d),(?=\d{3}\b)/g, '$1')
  return new Set((plain.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, '')))
}

export function checkRetype(
  source: string,
  parts: QuestionPart[],
  marks: number | null
): { ok: boolean; reason?: 'numbers' | 'marks' } {
  if (!parts.length) return { ok: false, reason: 'marks' }
  const page = numbers(source.replace(HEADING, '').replace(PRINTED_MARKS, ' '))
  const typed = numbers(parts.map((p) => `${p.prompt} ${p.expectedLatex ?? ''}`).join(' '))
  for (const n of page) if (!typed.has(n)) return { ok: false, reason: 'numbers' }
  if (marks && parts.reduce((n, p) => n + p.marks, 0) !== marks)
    return { ok: false, reason: 'marks' }
  return { ok: true }
}

/** A line of text on a page, 0 at the page top and 1 at its bottom. */
export interface LineBox {
  text: string
  top: number
  bottom: number
}

/** Words that say a question leans on something drawn. */
const FIGURE_WORDS = /\b(diagram|graph|table|figure|chart|shown below|following image)s?\b/i
/** A gap between two lines this tall (a fifth of a page) holds a drawing, not text. */
const FIGURE_GAP = 0.15
/** Room left above the first line, so its tops aren't clipped. */
const PAD = 0.01

const squash = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** Where a question starts on a page: the line its text opens with, else its printed number. */
export function startTop(lines: LineBox[], text: string, number: string): number | null {
  const first = squash(text.split('\n').find((l) => l.trim()) ?? '').slice(0, 30)
  if (first.length >= 4) {
    const hit = lines.find((l) => {
      const t = squash(l.text)
      return t.length >= 4 && (t.startsWith(first) || first.startsWith(t))
    })
    if (hit) return hit.top
  }
  const numbered = new RegExp(`^\\s*${number.replace(/[^\w]/g, '')}\\s*[.)]`)
  return lines.find((l) => numbered.test(l.text))?.top ?? null
}

/**
 * The slices of its pages a question's picture is cut from: from its first line to the next
 * question's first line when that starts on its last page, else to the page end; pages in
 * between whole.
 */
export function questionCrop(q: {
  pages: [number, number]
  text: string
  number: string
  lines: Map<number, LineBox[]>
  next: { page: number; text: string; number: string } | null
}): QuestionCrop[] {
  const [from, to] = q.pages
  const start = startTop(q.lines.get(from) ?? [], q.text, q.number) ?? 0
  const end =
    q.next && q.next.page === to
      ? startTop(
          (q.lines.get(to) ?? []).filter((l) => to !== from || l.top > start),
          q.next.text,
          q.next.number
        )
      : null
  const out: QuestionCrop[] = []
  for (let page = from; page <= to; page++) {
    const top = page === from ? Math.max(0, start - PAD) : 0
    const bottom = page === to && end !== null ? Math.max(0, end - PAD / 2) : 1
    if (bottom > top) out.push({ page, top, bottom })
  }
  return out
}

/** Whether a question shows a drawing: it says so, or its slice of a page has a tall empty gap. */
export function hasFigure(
  text: string,
  crop: QuestionCrop[],
  lines: Map<number, LineBox[]>
): boolean {
  if (FIGURE_WORDS.test(text)) return true
  return crop.some((c) => {
    const inside = (lines.get(c.page) ?? [])
      .filter((l) => l.top >= c.top && l.bottom <= c.bottom)
      .sort((a, b) => a.top - b.top)
    return inside.some((l, i) => i > 0 && l.top - inside[i - 1].bottom > FIGURE_GAP)
  })
}

/**
 * Whether a question shows as a picture: his choice when he made one, else when it has a figure
 * or its retype is missing or failed its check. Without a crop there is no picture to show.
 */
export function showsAsPicture(q: PastQuestion): boolean {
  if (!q.crop?.length) return false
  if (q.showAs) return q.showAs === 'picture'
  return q.hasFigure || !q.retype?.length || !checkRetype(q.text, q.retype, q.marks || null).ok
}

/**
 * The pixel rectangle of a page picture between `top` and `bottom` (0 to 1 from the page top),
 * from lc-page's ?top=&bottom= query. Null when the band is missing, malformed or empty.
 */
export function bandRect(
  width: number,
  height: number,
  top: string | null,
  bottom: string | null
): { x: number; y: number; width: number; height: number } | null {
  if (top === null || bottom === null) return null
  const t = Number(top)
  const b = Number(bottom)
  if (!Number.isFinite(t) || !Number.isFinite(b) || t < 0 || b > 1 || b <= t) return null
  const y = Math.floor(t * height)
  const h = Math.min(height, Math.ceil(b * height)) - y
  return h > 0 ? { x: 0, y, width, height: h } : null
}
