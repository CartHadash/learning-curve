/**
 * Runs the PDFKit helper (native/pdftext, built to resources/bin/lc-pdftext) at background
 * priority: macOS's `taskpolicy -b` puts it on the efficiency cores with throttled disk access, so
 * reading a book never makes the fans spin up or the lesson window stall.
 */
import { execFile } from 'node:child_process'
import { parsePageLines, type PageText } from '../../core/library/pages'
import { tMain } from '../language/i18n'

export type PdfTextErrorCode = 'unreadable' | 'locked' | 'timeout' | 'failed'

export type OcrMode = 'fast' | 'accurate'

export class PdfTextError extends Error {
  constructor(
    public readonly code: PdfTextErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'PdfTextError'
  }
}

export interface PdfInfo {
  pages: number
  outline: Array<{ title: string; page: number; depth: number }>
}

export interface PageLine {
  text: string
  top: number
  bottom: number
}

const TASKPOLICY = '/usr/sbin/taskpolicy'

export class PdfText {
  constructor(
    private readonly bin: string,
    private readonly timeoutMs = 60_000
  ) {}

  async info(file: string, signal?: AbortSignal): Promise<PdfInfo> {
    return JSON.parse(await this.run(['info', file], signal)) as PdfInfo
  }

  /** Text of pages from…to (1-based, inclusive, clamped to the book). */
  async pages(file: string, from: number, to: number, signal?: AbortSignal): Promise<PageText[]> {
    return parsePageLines(await this.run(['pages', file, String(from), String(to)], signal))
  }

  /**
   * Text recognised from a picture of each page (macOS Vision, on the device), for scans with no
   * text layer. 'accurate' takes about a second of CPU a page; 'fast' about a tenth of that and,
   * on his printed papers, read almost word for word the same (measured 2026-11-18).
   */
  async ocr(
    file: string,
    from: number,
    to: number,
    signal?: AbortSignal,
    mode: OcrMode = 'accurate'
  ): Promise<PageText[]> {
    return parsePageLines(await this.run(['ocr', file, String(from), String(to), mode], signal))
  }

  /** Draws one page to a JPEG at `out`, its longer side `longSide` pixels. */
  async render(
    file: string,
    page: number,
    out: string,
    longSide = 1400,
    signal?: AbortSignal
  ): Promise<{ width: number; height: number }> {
    return JSON.parse(
      await this.run(['render', file, String(page), out, String(longSide)], signal)
    ) as { width: number; height: number }
  }

  /** The text recognised in a photo (Vision, on the device), lines in reading order. */
  async ocrImage(file: string, signal?: AbortSignal): Promise<string> {
    const [page] = parsePageLines(await this.run(['ocr-image', file], signal))
    return page?.text ?? ''
  }

  /** Draws a photo to a JPEG at `out`, the right way up, its longer side `longSide` pixels. */
  async renderImage(
    file: string,
    out: string,
    longSide = 1400,
    signal?: AbortSignal
  ): Promise<{ width: number; height: number }> {
    return JSON.parse(await this.run(['render-image', file, out, String(longSide)], signal)) as {
      width: number
      height: number
    }
  }

  /** Each text line of one page with where it sits: 0 is the page top, 1 its bottom. */
  async lines(file: string, page: number, signal?: AbortSignal): Promise<PageLine[]> {
    const out = await this.run(['lines', file, String(page)], signal)
    return out
      .split('\n')
      .filter((l) => l.trim())
      .flatMap((l) => {
        const v = JSON.parse(l) as Partial<PageLine>
        return typeof v.text === 'string' &&
          typeof v.top === 'number' &&
          typeof v.bottom === 'number'
          ? [{ text: v.text, top: v.top, bottom: v.bottom }]
          : []
      })
  }

  private run(args: string[], signal?: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(
        TASKPOLICY,
        ['-b', this.bin, ...args],
        { timeout: this.timeoutMs, maxBuffer: 64 * 1024 * 1024, signal, encoding: 'utf8' },
        (err, stdout) => {
          if (!err) return resolve(stdout)
          // For a process that ran and exited, `code` is its exit status (a number).
          const exit = (err as { code?: unknown }).code
          const killed = (err as { killed?: boolean }).killed
          if (killed || err.name === 'AbortError')
            return reject(new PdfTextError('timeout', tMain('main.data.pdf.too_long')))
          if (exit === 2)
            return reject(new PdfTextError('unreadable', tMain('main.data.pdf.not_readable')))
          if (exit === 3) return reject(new PdfTextError('locked', tMain('main.data.pdf.locked')))
          if (exit === 4)
            return reject(new PdfTextError('failed', tMain('main.data.pdf.page_not_drawn')))
          reject(
            new PdfTextError('failed', tMain('main.data.pdf.reader_failed', { error: err.message }))
          )
        }
      )
    })
  }
}
