/** The scanner behind no-literal-text.test.ts (see there). */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

export const ROOT = join(__dirname, '..', '..')
export const SRC = join(ROOT, 'src', 'renderer', 'src')

/** Words that are the same in every language. */
const ALLOWED = new Set(['Learning Curve', 'IB', 'LaTeX', 'Python', 'SQL', 'PDF', 'Toddle'])
const ATTRS = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label'])
/** Elements whose text is code or keys, never prose. */
const VERBATIM = new Set(['code', 'kbd', 'pre'])
const LETTER = /\p{L}/u

export function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return tsxFiles(p)
    return p.endsWith('.tsx') ? [p] : []
  })
}

const tagName = (n: ts.JsxOpeningLikeElement): string => n.tagName.getText()

function insideVerbatim(node: ts.Node): boolean {
  for (let p = node.parent; p; p = p.parent)
    if (ts.isJsxElement(p) && VERBATIM.has(tagName(p.openingElement))) return true
  return false
}

/** The hard-coded texts in one file, as "line: text". */
export function literalTexts(file: string): string[] {
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const add = (node: ts.Node, text: string): void => {
    const t = text.replace(/\s+/g, ' ').trim()
    if (!LETTER.test(t) || ALLOWED.has(t) || insideVerbatim(node)) return
    const line = src.getLineAndCharacterOfPosition(node.getStart()).line + 1
    found.push(`${line}: ${t}`)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) add(node, node.text)
    else if (
      ts.isJsxAttribute(node) &&
      ATTRS.has(node.name.getText()) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    )
      add(node, node.initializer.text)
    ts.forEachChild(node, visit)
  }
  visit(src)
  return found
}
