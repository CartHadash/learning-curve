/**
 * "Tell me more" (final-version design §6.3): a teaching turn may end with one block between a
 * line `:::more` and a line `:::`, shown folded under the main text. Anything that doesn't fit
 * that shape (unclosed, empty, a second block) keeps its text in the main part, so nothing is
 * ever swallowed. Pure, for tests.
 */
const OPEN = ':::more'
const CLOSE = ':::'

export function splitMore(markdown: string): { main: string; more: string | null } {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  let more: string | null = null
  const keep: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t === OPEN && more === null) {
      const end = lines.findIndex((l, j) => j > i && l.trim() === CLOSE)
      const body =
        end === -1
          ? ''
          : lines
              .slice(i + 1, end)
              .join('\n')
              .trim()
      if (end !== -1 && body) {
        more = body
        i = end
        continue
      }
      continue // an unclosed or empty block: drop only the marker
    }
    if (t === OPEN || t === CLOSE) continue
    keep.push(lines[i])
  }
  const main = keep
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { main, more }
}
