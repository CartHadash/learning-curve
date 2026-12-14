/**
 * The one reader the library and the teacher use. PDFs go to the PDFKit helper; code, notebooks and
 * text files are read here (they are just text), cut into numbered pages by core/library/text-files.
 * Both look the same to the indexer, the teacher's tools and the page pictures.
 */
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  MAX_NOTEBOOK_BYTES,
  MAX_TEXT_BYTES,
  isNotebook,
  isTextFile,
  textPages
} from '../../core/library/text-files'
import type { PageText } from '../../core/library/pages'
import { PdfTextError, type OcrMode, type PdfInfo } from './pdftext'
import { tMain } from '../language/i18n'

export interface PdfReader {
  info(file: string, signal?: AbortSignal): Promise<PdfInfo>
  pages(file: string, from: number, to: number, signal?: AbortSignal): Promise<PageText[]>
  ocr(
    file: string,
    from: number,
    to: number,
    signal?: AbortSignal,
    mode?: OcrMode
  ): Promise<PageText[]>
  render(
    file: string,
    page: number,
    out: string,
    longSide?: number
  ): Promise<{ width: number; height: number }>
}

type Parsed = ReturnType<typeof textPages>

export class SourceText implements PdfReader {
  /** The last few files read, so a big notebook isn't parsed again for every few pages. */
  private cache = new Map<string, { key: string; parsed: Parsed }>()

  constructor(
    private readonly pdf: PdfReader,
    private readonly fs: { readFile?: (path: string) => Promise<string> } = {}
  ) {}

  /** The whole text file as pages, checked for size first. */
  private async read(file: string): Promise<Parsed> {
    const max = isNotebook(file) ? MAX_NOTEBOOK_BYTES : MAX_TEXT_BYTES
    try {
      const s = await stat(file)
      const key = `${s.size}:${s.mtimeMs}`
      const hit = this.cache.get(file)
      if (hit?.key === key) return hit.parsed
      if (s.size > max)
        throw new Error(tMain('main.data.library.too_big', { mb: Math.round(max / 1024 / 1024) }))
      const text = await (this.fs.readFile ?? ((p: string) => readFile(p, 'utf8')))(file)
      const parsed = textPages(basename(file), text)
      this.cache.delete(file)
      this.cache.set(file, { key, parsed })
      if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value!)
      return parsed
    } catch (e) {
      throw new PdfTextError(
        'unreadable',
        e instanceof Error && !('code' in e) ? e.message : tMain('main.data.library.unreadable')
      )
    }
  }

  async info(file: string, signal?: AbortSignal): Promise<PdfInfo> {
    if (!isTextFile(file)) return this.pdf.info(file, signal)
    const { pages, outline } = await this.read(file)
    return { pages: pages.length, outline }
  }

  async pages(file: string, from: number, to: number, signal?: AbortSignal): Promise<PageText[]> {
    if (!isTextFile(file)) return this.pdf.pages(file, from, to, signal)
    return (await this.read(file)).pages.filter((p) => p.page >= from && p.page <= to)
  }

  /** A text file has no pictures of pages: its "recognised" text is just its text. */
  async ocr(
    file: string,
    from: number,
    to: number,
    signal?: AbortSignal,
    mode?: OcrMode
  ): Promise<PageText[]> {
    if (!isTextFile(file)) return this.pdf.ocr(file, from, to, signal, mode)
    return this.pages(file, from, to)
  }

  async render(
    file: string,
    page: number,
    out: string,
    longSide?: number
  ): Promise<{ width: number; height: number }> {
    if (isTextFile(file))
      throw new PdfTextError('unreadable', tMain('main.data.library.no_page_to_draw'))
    return this.pdf.render(file, page, out, longSide)
  }
}
