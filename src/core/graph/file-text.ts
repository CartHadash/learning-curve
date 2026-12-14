/**
 * A document's pages, cut into parts small enough for one extraction call each. Pages stay whole
 * where they fit and are marked "[Page n]" so ideas can be traced; pages with no text (images
 * the reader couldn't recognise) are skipped and counted. Only the first few parts are used, so
 * one large textbook can't spend a whole afternoon's usage.
 */

export interface FileParts {
  parts: string[]
  /** Pages with no text at all. */
  skipped: number
  /** Whether the document went on beyond the parts kept. */
  truncated: boolean
}

export function fileParts(
  pages: Array<{ page: number; text: string }>,
  partChars = 24_000,
  maxParts = 6
): FileParts {
  const parts: string[] = []
  let current = ''
  let skipped = 0
  let truncated = false
  for (const p of pages) {
    const text = p.text.replace(/[ \t]+/g, ' ').trim()
    if (!text) {
      skipped++
      continue
    }
    let block = `[Page ${p.page}]\n${text}`
    if (block.length > partChars) block = `${block.slice(0, partChars - 1)}…`
    if (current && current.length + block.length + 2 > partChars) {
      parts.push(current)
      current = ''
      if (parts.length === maxParts) {
        truncated = true
        break
      }
    }
    current = current ? `${current}\n\n${block}` : block
  }
  if (current && parts.length < maxParts) parts.push(current)
  else if (current) truncated = true
  return { parts, skipped, truncated }
}
