/**
 * Maths written with \( \) and \[ \] turned into the dollars the lesson renders (remark-math reads
 * only those). Claude writes dollars; GPT models often write the bracket forms, which would show
 * as raw source, or as plain brackets once Markdown has eaten the backslashes. Code blocks and
 * inline code are left exactly as they are, and an opening with no closing is left alone.
 */
const DISPLAY = /\\\[([\s\S]+?)\\\]/g
const INLINE = /\\\(([\s\S]+?)\\\)/g
/** Fenced blocks (closed or still streaming) and inline code, kept apart from the prose. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/

export function dollarMath(markdown: string): string {
  if (!markdown.includes('\\(') && !markdown.includes('\\[')) return markdown
  return markdown
    .split(CODE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(DISPLAY, (_, body: string) => '$$' + body + '$$')
            .replace(INLINE, (_, body: string) => '$' + body + '$')
    )
    .join('')
}
