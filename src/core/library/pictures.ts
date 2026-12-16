/**
 * Picture slides (design 2026-12-15): rules for pages whose content is mostly pictures. Which
 * files are picture-heavy, which page text to keep, and which pages are worth a look by a cheap
 * vision model (maths or a graph that text recognition breaks).
 */

/** Letters and digits in a text: what counts as content, whatever the language. */
export function letters(text: string): number {
  return text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
}

const lines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/**
 * A page that is only a title: a line or two of a few words, not a sentence. On a slide the rest
 * is usually a picture ("1) Indefinite Integrals" over a formula drawn as an image).
 */
export function titleOnly(text: string): boolean {
  const all = lines(text)
  if (!all.length || all.length > 2) return false
  const joined = all.join(' ')
  const words = joined.split(/\s+/).filter(Boolean).length
  return words <= 6 && letters(text) < 50 && !/[.!?]$/.test(joined)
}

/** A page with next to no text, or only a title, is probably a picture and worth recognising. */
export function looksPictured(text: string): boolean {
  return letters(text) < 20 || titleOnly(text)
}

/** Below this many letters a page is thin: a slide's worth, not a page of prose. */
const THIN_LETTERS = 120
/** A file is picture-heavy when at least this share of its pages are thin. */
const HEAVY_SHARE = 0.6

/** Most pages have little embedded text: a slide deck of pictures, or a scan. */
export function isPictureHeavy(pages: string[]): boolean {
  if (!pages.length) return false
  const thin = pages.filter((t) => looksPictured(t) || letters(t) < THIN_LETTERS).length
  return thin / pages.length >= HEAVY_SHARE
}

/**
 * The text to keep for a page: what was recognised from its picture when that holds clearly more
 * than the embedded text (the picture had content of its own: a formula under a title), else the
 * embedded text, which has no misread letters.
 */
export function betterText(embedded: string, recognised: string): string {
  const e = letters(embedded)
  const r = letters(recognised)
  return r - e >= Math.max(5, e * 0.25) ? recognised.trim() : embedded.trim() || recognised.trim()
}

/** Signs of maths that text recognition reads badly. */
const MATH_SIGNS = /[∫∑∏√π≤≥≠±∞∂∆Δθλμσ→⇒≈∈⁄÷×]/u
const MATH_PATTERNS: RegExp[] = [
  // f(x), g(t)
  /\b[a-zA-Z]\s*\(\s*[a-zA-Z]\s*\)/,
  // dx, dy, dt
  /\bd[xyt]\b/,
  // x^2, or a superscript read as a plain digit: x2
  /\b[a-z]\s*\^\s*\d|\b[a-z]\d\b/,
  /\b(sin|cos|tan|ln|log|lim|exp|max|min)\b/,
  // an equation: something = something
  /[\w)]\s*=\s*[-\w(]/,
  // a fraction
  /\b\d+\s*\/\s*\d+\b|\b[a-z]\s*\/\s*[a-z]\b/,
  // "+ C" after an integral
  /\+\s*C\b/
]
const GRAPH_WORDS =
  /\b(axis|axes|graph|figure|fig\.|plot|curve|shaded|diagram|tangent|gradient|area under|asymptote)\b/i

/** How strongly recognised text looks like maths or a graph (0 is plain prose). */
export function pictureScore(recognised: string): number {
  let score = 0
  if (MATH_SIGNS.test(recognised)) score += 2
  for (const p of MATH_PATTERNS) if (p.test(recognised)) score += 1
  if (GRAPH_WORDS.test(recognised)) score += 2
  // Unbalanced brackets: a formula broken in reading.
  const open = (recognised.match(/\(/g) ?? []).length
  const close = (recognised.match(/\)/g) ?? []).length
  if (open !== close) score += 1
  // Many tiny fragments are axis ticks and labels: a graph.
  if (lines(recognised).filter((l) => l.length <= 3).length >= 4) score += 2
  return score
}

/**
 * Whether a page is worth the vision model: its content is mostly in the picture (the embedded
 * text is thin, or the picture held clearly more), and what was recognised shows maths or a graph.
 */
export function needsVision(embedded: string, recognised: string): boolean {
  const inPicture = looksPictured(embedded) || letters(recognised) - letters(embedded) >= 15
  return inPicture && pictureScore(recognised) >= 2
}

/** Longest page text kept from the vision model. */
export const VISION_TEXT_MAX = 6000

/** The model's reply as page text: fences taken off, cut to size; null when there is nothing. */
export function visionText(reply: string): string | null {
  const text = reply
    .trim()
    .replace(/^```(?:markdown|md)?\s*\n/i, '')
    .replace(/\n?```\s*$/, '')
    .trim()
  return text ? text.slice(0, VISION_TEXT_MAX) : null
}
