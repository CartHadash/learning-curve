/**
 * Slides (.pptx) read straight from the file: a deck is a zip of XML, one file a slide. Only the
 * text is read; each slide becomes one page, its title first.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
    }
    return ENTITIES[e.toLowerCase()] ?? all
  })
}

/** The text of one paragraph (`<a:p>`): its runs joined. */
const paragraphText = (p: string): string =>
  decode([...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]).join(''))
    .replace(/\s+/g, ' ')
    .trim()

const paragraphs = (xml: string): string[] =>
  [...xml.matchAll(/<a:p[\s>][\s\S]*?<\/a:p>/g)].map((m) => paragraphText(m[0])).filter(Boolean)

/** A slide's text: the title placeholder's lines first, then every other paragraph in order. */
export function slideText(xml: string): string {
  const shapes = [...xml.matchAll(/<p:sp[\s>][\s\S]*?<\/p:sp>/g)].map((m) => m[0])
  const isTitle = (s: string): boolean => /<p:ph\b[^>]*type="(?:title|ctrTitle)"/.test(s)
  const title = shapes.filter(isTitle).flatMap(paragraphs)
  const rest = shapes.length
    ? shapes.filter((s) => !isTitle(s)).flatMap(paragraphs)
    : paragraphs(xml)
  return [...title, ...rest].join('\n')
}

const slideNo = (name: string): number => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0)

/**
 * The slide files in the order the deck shows them (presentation.xml's list, through its
 * relationships); file numbers when that list can't be read. `names` are the zip's slide entries.
 */
export function slideOrder(
  presentationXml: string | null,
  relsXml: string | null,
  names: string[]
): string[] {
  const byNumber = [...names].sort((a, b) => slideNo(a) - slideNo(b))
  if (!presentationXml || !relsXml) return byNumber
  const targets = new Map<string, string>()
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1]
    const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1]
    if (id && target) targets.set(id, `ppt/${target.replace(/^\/?(?:ppt\/)?/, '')}`)
  }
  const have = new Set(names)
  const listed = [...presentationXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
    .map((m) => targets.get(m[1]))
    .filter((n): n is string => !!n && have.has(n))
  return listed.length ? [...new Set(listed)] : byNumber
}
