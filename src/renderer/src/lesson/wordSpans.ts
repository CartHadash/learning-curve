/**
 * The tutor's words arrive softly (motion design 2026-12-03): a rehype plugin that wraps each word
 * written at or after a source offset in `<span class="w-new">`, which CSS fades in. Earlier words
 * are left as plain text, so history and text already shown never move. Maths, code and links are
 * never split into words: a new one is wrapped whole in `.b-new`. Runs before rehype-katex.
 */
import type { Element, ElementContent, Root, RootContent, Text } from 'hast'

const SKIP_TAGS = new Set(['pre', 'code', 'a', 'svg'])
const SKIP_CLASSES = ['math-inline', 'math-display', 'language-math', 'katex']

function classes(el: Element): string[] {
  const cls: unknown = el.properties?.className
  return Array.isArray(cls) ? cls.map(String) : String(cls ?? '').split(' ')
}

function hasClass(el: Element, name: string): boolean {
  return classes(el).includes(name)
}

function skipped(el: Element): boolean {
  return SKIP_TAGS.has(el.tagName) || classes(el).some((c) => SKIP_CLASSES.includes(c))
}

/** The text split into words and the spaces between them; words from `cut` on are wrapped. */
function split(text: Text, cut: number): ElementContent[] {
  const out: ElementContent[] = []
  let at = 0
  let plain = ''
  for (const part of text.value.split(/(\s+)/)) {
    if (!part) continue
    if (/^\s/.test(part) || at < cut) plain += part
    else {
      if (plain) out.push({ type: 'text', value: plain })
      plain = ''
      out.push({
        type: 'element',
        tagName: 'span',
        properties: { className: ['w-new'] },
        children: [{ type: 'text', value: part }]
      })
    }
    at += part.length
  }
  if (plain) out.push({ type: 'text', value: plain })
  return out
}

/**
 * Where in the text value the new words start, or null when none of it is new. A text node that
 * straddles `from` is only cut when its value maps one to one onto its source (no escapes or
 * entities); otherwise it is treated as already shown, so nothing old ever flashes.
 */
function cutOf(text: Text, from: number): number | null {
  const start = text.position?.start.offset
  const end = text.position?.end.offset
  if (start === undefined || end === undefined) return null
  if (start >= from) return 0
  if (end <= from || end - start !== text.value.length) return null
  return from - start
}

/**
 * A block that arrives whole (maths, code, a link) inside a wrapper that fades it in as one. A
 * wrapper rather than a class on the element: rehype-katex replaces the maths element, and the
 * code and link components drop its class, so a class would be lost.
 */
function wholeBlock(el: Element): Element {
  const display = el.tagName === 'pre' || hasClass(el, 'math-display')
  return {
    type: 'element',
    tagName: display ? 'div' : 'span',
    properties: { className: ['b-new'] },
    children: [el]
  }
}

function walk(node: Root | Element, from: number): void {
  const next: Array<RootContent | ElementContent> = []
  for (const child of node.children) {
    if (child.type === 'element') {
      if (!skipped(child)) {
        walk(child, from)
        next.push(child)
      } else {
        const start = child.position?.start.offset
        next.push(start !== undefined && start >= from ? wholeBlock(child) : child)
      }
    } else if (child.type === 'text') {
      const cut = cutOf(child, from)
      if (cut === null) next.push(child)
      else next.push(...split(child, cut))
    } else next.push(child)
  }
  node.children = next as typeof node.children
}

export function rehypeWordSpans(opts: { from: number }): (tree: Root) => void {
  return (tree) => walk(tree, opts.from)
}
