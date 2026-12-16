/**
 * Code, notebooks and plain-text files, read as "pages" so they go through the same index and
 * teacher tools as his PDFs. A page is a run of numbered lines (so Claude can say "line 42"); a
 * Jupyter notebook becomes its cells in order, with what each code cell printed, its pictures left
 * out and long output shortened (his choice, 2026-12-01).
 */
import type { PageText } from './pages'
import type { OutlineEntry } from './contents'

/** Files a lesson can take. */
export const SOURCE_EXTENSIONS = [
  '.pdf',
  '.py',
  '.ipynb',
  '.txt',
  '.md',
  '.csv',
  '.sql',
  '.java',
  '.js',
  '.html',
  '.css',
  '.json',
  // Slides and photos (file pipeline run 5): read by SourceText, a slide or a photo a page.
  '.pptx',
  '.png',
  '.jpg',
  '.jpeg',
  '.heic',
  '.heif',
  '.webp'
]
/** Decks read straight from the file, one page a slide. */
export const SLIDE_EXTENSIONS = ['.pptx']
/** Photos and pictures, read by on-device text recognition, one page each. */
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.heic', '.heif', '.webp']
/** Files his library folders are searched for (PDFs, and his Python, 2026-12-01). */
export const LIBRARY_EXTENSIONS = ['.pdf', '.py', '.ipynb']

export const LINES_PER_PAGE = 80
/** Above this a code or text file isn't read: it is almost certainly data, not something to study. */
export const MAX_TEXT_BYTES = 2 * 1024 * 1024
/** Notebooks carry their pictures inside, so they may be much bigger before the text is found. */
export const MAX_NOTEBOOK_BYTES = 50 * 1024 * 1024
/** Lines of one output kept before it is cut short. */
const OUTPUT_LINES = 20

const ext = (path: string): string => {
  const m = /\.[^./\\]+$/.exec(path)
  return m ? m[0].toLowerCase() : ''
}
export const isSourceFile = (path: string): boolean => SOURCE_EXTENSIONS.includes(ext(path))
export const isLibraryFile = (path: string): boolean => LIBRARY_EXTENSIONS.includes(ext(path))
export const isSlidesFile = (path: string): boolean => SLIDE_EXTENSIONS.includes(ext(path))
export const isImageFile = (path: string): boolean => IMAGE_EXTENSIONS.includes(ext(path))
/** A source that is read as text here rather than by the PDF helper (not a deck or a photo). */
export const isTextFile = (path: string): boolean =>
  isSourceFile(path) && ext(path) !== '.pdf' && !isSlidesFile(path) && !isImageFile(path)
export const isNotebook = (path: string): boolean => ext(path) === '.ipynb'

/** Lines of a file, without the empty "line" after a final newline. */
function linesOf(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length > 1 && lines.at(-1) === '') lines.pop()
  return lines
}

export function textPages(
  name: string,
  content: string
): { pages: PageText[]; outline: OutlineEntry[] } {
  if (content.includes('\u0000'))
    throw new Error('This file isn’t a text file, so it can’t be read.')
  return isNotebook(name) ? notebookPages(content) : plainPages(name, content)
}

function plainPages(name: string, content: string): { pages: PageText[]; outline: OutlineEntry[] } {
  const lines = linesOf(content)
  const width = String(lines.length).length
  const numbered = lines.map((l, i) => `${String(i + 1).padStart(width)} | ${l}`)
  const pages: PageText[] = []
  for (let i = 0; i < numbered.length; i += LINES_PER_PAGE)
    pages.push({ page: pages.length + 1, text: numbered.slice(i, i + LINES_PER_PAGE).join('\n') })
  const pageOf = (line: number): number => Math.floor(line / LINES_PER_PAGE) + 1
  return { pages, outline: ext(name) === '.py' ? pythonOutline(lines, pageOf) : [] }
}

/** Top-level classes and functions, and the methods inside a class. */
function pythonOutline(lines: string[], pageOf: (line: number) => number): OutlineEntry[] {
  const out: OutlineEntry[] = []
  let inClass = false
  lines.forEach((line, i) => {
    const top = /^(?:async\s+)?(class|def)\s+([A-Za-z_]\w*)/.exec(line)
    if (top) {
      inClass = top[1] === 'class'
      out.push({ title: `${top[1]} ${top[2]}`, page: pageOf(i), depth: 0 })
      return
    }
    // Code back at the left margin ends the class; a comment there doesn't.
    if (line.trim() && !/^\s/.test(line) && !line.startsWith('#')) inClass = false
    const method = inClass && /^\s+(?:async\s+)?def\s+([A-Za-z_]\w*)/.exec(line)
    if (method) out.push({ title: `def ${method[1]}`, page: pageOf(i), depth: 1 })
  })
  return out
}

type Multiline = string | string[] | undefined
const joined = (s: Multiline): string => (Array.isArray(s) ? s.join('') : (s ?? ''))
// Terminal colour codes in tracebacks: ESC [ … letter.
// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string): string => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')

interface NotebookOutput {
  output_type?: string
  text?: Multiline
  /** nbformat 3 kept pictures as top-level keys (png, jpeg). */
  png?: string
  jpeg?: string
  data?: Record<string, Multiline>
  ename?: string
  evalue?: string
  traceback?: string[]
}
interface NotebookCell {
  cell_type?: string
  source?: Multiline
  execution_count?: number | null
  outputs?: NotebookOutput[]
  /** nbformat 3: code was `input`, its run number `prompt_number`, headings had a `level`. */
  input?: Multiline
  prompt_number?: number | null
  level?: number
}

/** An nbformat 3 cell in today's shape (output types pyout and pyerr were renamed later). */
function fromV3(c: NotebookCell): NotebookCell {
  const outputs = c.outputs?.map((o) =>
    o.output_type === 'pyout'
      ? { ...o, output_type: 'execute_result' }
      : o.output_type === 'pyerr'
        ? { ...o, output_type: 'error' }
        : o
  )
  if (c.cell_type === 'heading')
    return { cell_type: 'markdown', source: `${'#'.repeat(c.level ?? 1)} ${joined(c.source)}` }
  return {
    ...c,
    source: c.source ?? c.input,
    execution_count: c.execution_count ?? c.prompt_number,
    outputs
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  nbsp: ' '
}
/** A styled table (a pandas DataFrame shown as HTML only) as rows of text. */
function htmlToText(html: string): string {
  return html
    .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' | ')
    .replace(/<\/tr>|<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e])
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * One output as text lines, cut to OUTPUT_LINES. An error keeps its end instead (where the actual
 * error is, after the frames inside pandas or numpy) and always closes with "KeyError: 'col'".
 */
function outputLines(o: NotebookOutput): string[] {
  if (o.output_type === 'error') {
    const error = `${o.ename ?? 'Error'}: ${o.evalue ?? ''}`
    const lines = o.traceback?.length ? linesOf(stripAnsi(o.traceback.join('\n'))) : []
    if (lines.at(-1)?.trim() !== error) lines.push(error)
    if (lines.length <= OUTPUT_LINES) return lines
    return [`… (${lines.length - OUTPUT_LINES} earlier lines)`, ...lines.slice(-OUTPUT_LINES)]
  }
  let text: string
  if (o.output_type === 'stream') text = joined(o.text)
  else if ((o.data && Object.keys(o.data).some((k) => k.startsWith('image/'))) || o.png || o.jpeg)
    text = '[picture]'
  else if (o.data?.['text/plain'] !== undefined) text = joined(o.data['text/plain'])
  else if (o.data?.['text/html'] !== undefined) text = htmlToText(joined(o.data['text/html']))
  else text = joined(o.text)
  const lines = linesOf(stripAnsi(text).replace(/\n$/, ''))
  if (lines.length <= OUTPUT_LINES) return lines
  return [...lines.slice(0, OUTPUT_LINES), `… (${lines.length - OUTPUT_LINES} more lines)`]
}

function cellLines(c: NotebookCell): string[] {
  const source = linesOf(joined(c.source))
  if (c.cell_type !== 'code') return source
  const out = (c.outputs ?? []).flatMap(outputLines).filter((l, i, all) => l || i < all.length - 1)
  return [`In [${c.execution_count ?? ' '}]:`, ...source, ...(out.length ? ['Out:', ...out] : [])]
}

function notebookPages(content: string): { pages: PageText[]; outline: OutlineEntry[] } {
  let cells: NotebookCell[]
  try {
    const parsed = JSON.parse(content) as { cells?: unknown; worksheets?: unknown }
    if (Array.isArray(parsed.cells)) cells = parsed.cells as NotebookCell[]
    else if (Array.isArray(parsed.worksheets))
      cells = (parsed.worksheets as Array<{ cells?: NotebookCell[] }>)
        .flatMap((w) => w.cells ?? [])
        .map(fromV3)
    else throw new Error('no cells')
  } catch {
    throw new Error('This notebook couldn’t be read: it isn’t a valid Jupyter notebook file.')
  }
  const pages: string[][] = [[]]
  const outline: OutlineEntry[] = []
  for (const cell of cells) {
    const lines = cellLines(cell)
    let page = pages.at(-1)!
    // A cell starts a new page when it wouldn't fit; a cell longer than a page is split.
    if (page.length && page.length + 1 + lines.length > LINES_PER_PAGE) pages.push((page = []))
    for (const [i, line] of lines.entries()) {
      if (i === 0 && page.length) page.push('')
      if (page.length >= LINES_PER_PAGE) pages.push((page = []))
      page.push(line)
      // A heading belongs to the page it lands on, even deep in a long cell.
      const h = cell.cell_type === 'markdown' && /^(#{1,2})\s+(.+)$/.exec(line)
      if (h) outline.push({ title: h[2].trim(), page: pages.length, depth: h[1].length - 1 })
    }
  }
  return { pages: pages.map((p, i) => ({ page: i + 1, text: p.join('\n') })), outline }
}
