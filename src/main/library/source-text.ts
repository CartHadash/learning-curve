/**
 * The one reader the library and the teacher use. PDFs go to the PDFKit helper; code, notebooks and
 * text files are read here (they are just text), cut into numbered pages by core/library/text-files.
 * A photo is one page, its text recognised on the device by the same helper; a deck (.pptx) is one
 * page a slide, its text read straight from the file. All look the same to the indexer, the
 * teacher's tools and the page pictures.
 */
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  MAX_NOTEBOOK_BYTES,
  MAX_TEXT_BYTES,
  isImageFile,
  isNotebook,
  isSlidesFile,
  isTextFile,
  textPages
} from '../../core/library/text-files'
import { slideOrder, slideText } from '../../core/library/slides'
import { readZip } from './zip'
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
  /** The text recognised in a photo (on the device). */
  ocrImage?(file: string, signal?: AbortSignal): Promise<string>
  /** Draws a photo to a JPEG, its longer side `longSide` pixels. */
  renderImage?(
    file: string,
    out: string,
    longSide?: number
  ): Promise<{ width: number; height: number }>
}

type Parsed = ReturnType<typeof textPages>

/** Above this a deck isn't read (its pictures make it big; the text is a small part of it). */
export const MAX_SLIDES_BYTES = 300 * 1024 * 1024

export class SourceText implements PdfReader {
  /** The last few files read, so a big notebook isn't parsed again for every few pages. */
  private cache = new Map<string, { key: string; parsed: Parsed }>()

  constructor(
    private readonly pdf: PdfReader,
    private readonly fs: { readFile?: (path: string) => Promise<string> } = {}
  ) {}

  /** Files read here rather than by the PDF helper. */
  private ownFile(file: string): boolean {
    return isTextFile(file) || isSlidesFile(file) || isImageFile(file)
  }

  /** The whole file as pages, checked for size first. */
  private async read(file: string, signal?: AbortSignal): Promise<Parsed> {
    const max = isSlidesFile(file)
      ? MAX_SLIDES_BYTES
      : isNotebook(file)
        ? MAX_NOTEBOOK_BYTES
        : MAX_TEXT_BYTES
    try {
      const s = await stat(file)
      const key = `${s.size}:${s.mtimeMs}`
      const hit = this.cache.get(file)
      if (hit?.key === key) return hit.parsed
      if (s.size > max && !isImageFile(file))
        throw new Error(
          tMain(
            isSlidesFile(file) ? 'main.data.library.deck_too_big' : 'main.data.library.too_big',
            {
              mb: Math.round(max / 1024 / 1024)
            }
          )
        )
      const parsed = isImageFile(file)
        ? await this.readPhoto(file, signal)
        : isSlidesFile(file)
          ? deckPages(await readFile(file))
          : textPages(
              basename(file),
              await (this.fs.readFile ?? ((p: string) => readFile(p, 'utf8')))(file)
            )
      this.cache.delete(file)
      this.cache.set(file, { key, parsed })
      if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value!)
      return parsed
    } catch (e) {
      if (e instanceof PdfTextError) throw e
      throw new PdfTextError(
        'unreadable',
        e instanceof Error && !('code' in e) ? e.message : tMain('main.data.library.unreadable')
      )
    }
  }

  /** A photo as one page of recognised text. */
  private async readPhoto(file: string, signal?: AbortSignal): Promise<Parsed> {
    if (!this.pdf.ocrImage)
      throw new PdfTextError('unreadable', tMain('main.data.library.unreadable'))
    return { pages: [{ page: 1, text: await this.pdf.ocrImage(file, signal) }], outline: [] }
  }

  async info(file: string, signal?: AbortSignal): Promise<PdfInfo> {
    if (!this.ownFile(file)) return this.pdf.info(file, signal)
    const { pages, outline } = await this.read(file, signal)
    return { pages: pages.length, outline }
  }

  async pages(file: string, from: number, to: number, signal?: AbortSignal): Promise<PageText[]> {
    if (!this.ownFile(file)) return this.pdf.pages(file, from, to, signal)
    return (await this.read(file, signal)).pages.filter((p) => p.page >= from && p.page <= to)
  }

  /** A text file, deck or photo is already read as text: its "recognised" text is just that. */
  async ocr(
    file: string,
    from: number,
    to: number,
    signal?: AbortSignal,
    mode?: OcrMode
  ): Promise<PageText[]> {
    if (!this.ownFile(file)) return this.pdf.ocr(file, from, to, signal, mode)
    return this.pages(file, from, to, signal)
  }

  async render(
    file: string,
    page: number,
    out: string,
    longSide?: number
  ): Promise<{ width: number; height: number }> {
    if (isImageFile(file) && this.pdf.renderImage && page === 1)
      return this.pdf.renderImage(file, out, longSide)
    if (this.ownFile(file))
      throw new PdfTextError('unreadable', tMain('main.data.library.no_page_to_draw'))
    return this.pdf.render(file, page, out, longSide)
  }
}

/** A deck's slides as pages, in the order it shows them; its outline is the slide titles. */
export function deckPages(bytes: Buffer): Parsed {
  let entries: Map<string, Buffer>
  try {
    entries = readZip(
      bytes,
      (n) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(n) ||
        n === 'ppt/presentation.xml' ||
        n === 'ppt/_rels/presentation.xml.rels'
    )
  } catch {
    throw new Error(tMain('main.data.library.deck_unreadable'))
  }
  const text = (n: string): string | null => entries.get(n)?.toString('utf8') ?? null
  const names = [...entries.keys()].filter((n) => n.startsWith('ppt/slides/'))
  if (!names.length) throw new Error(tMain('main.data.library.no_slides'))
  const order = slideOrder(
    text('ppt/presentation.xml'),
    text('ppt/_rels/presentation.xml.rels'),
    names
  )
  const pages = order.map((n, i) => ({ page: i + 1, text: slideText(text(n) ?? '') }))
  const outline = pages
    .map((p) => ({ title: p.text.split('\n')[0] ?? '', page: p.page, depth: 0 }))
    .filter((o) => o.title)
  return { pages, outline }
}
