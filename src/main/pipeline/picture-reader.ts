/**
 * Picture slides (design 2026-12-15): a PDF whose pages are mostly pictures is read again from
 * the pictures. Every page goes through text recognition on the Mac (free); a page whose content
 * is maths or a graph goes to a cheap vision model, which writes it down as Markdown with LaTeX
 * and a description of the picture. Each page is stored once with how it was read, so nothing
 * runs twice, and a page the model could not read keeps its recognised text.
 */
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { LibraryRepo, PageReadStatus } from '../db/library-repo'
import type { ModelBackend } from '../engine/model-backend'
import type { PageText } from '../../core/library/pages'
import { pageChunks } from '../../core/library/pages'
import { betterText, isPictureHeavy, needsVision, visionText } from '../../core/library/pictures'
import slidePrompt from '../engine/prompts/read-slide.md?raw'
import { tMain } from '../language/i18n'

export const VISION_MODEL = 'haiku'
/** Pages recognised per helper call (about a second each). */
const OCR_PAGES = 8
/** Embedded text read per helper call. */
const TEXT_PAGES = 40
/** A page picture's longer side: enough for small print, about 1,400 image tokens. */
const PICTURE_SIDE = 1200
/** After this many vision failures in a row the model is left alone until the next run. */
const MAX_FAILURES = 3

/** Pages already settled: a `skipped` page is tried again when the vision model is on. */
const SETTLED: ReadonlySet<PageReadStatus> = new Set(['read', 'vision', 'failed'])

export interface PictureReaderDeps {
  library: Pick<LibraryRepo, 'getFile' | 'pageReads' | 'savePageRead'>
  pdf: {
    pages(file: string, from: number, to: number): Promise<PageText[]>
    ocr(file: string, from: number, to: number, signal?: AbortSignal): Promise<PageText[]>
    render(
      file: string,
      page: number,
      out: string,
      longSide?: number
    ): Promise<{ width: number; height: number }>
  }
  backend: ModelBackend
  /** Settings › Folders: whether hard pages may go to the vision model (on by default). */
  visionOn: () => boolean
  /** Where a page picture is drawn before it is sent and deleted. */
  tempDir: string
  model?: string
}

export interface PictureProgress {
  done: number
  total: number
}

export class PictureReader {
  constructor(private readonly deps: PictureReaderDeps) {}

  /**
   * Reads a file's pages from their pictures when it is picture-heavy. `progress` is told after
   * each page; `stop` ends the run between pages (a change he made). False when stopped.
   */
  async read(
    fileId: number,
    progress: (p: PictureProgress) => void,
    stop: () => boolean = () => false
  ): Promise<boolean> {
    const { library, pdf } = this.deps
    const file = library.getFile(fileId)
    const total = file?.pages ?? 0
    if (!file || !total || !/\.pdf$/i.test(file.path)) return true

    const embedded = new Map<number, string>()
    for (const [from, to] of pageChunks(total, TEXT_PAGES))
      for (const p of await pdf.pages(file.path, from, to)) embedded.set(p.page, p.text)
    const reads = library.pageReads(fileId)
    // A file started before (it has rows) carries on even if its stored text now looks fuller.
    if (
      !reads.size &&
      !isPictureHeavy(Array.from({ length: total }, (_, i) => embedded.get(i + 1) ?? ''))
    )
      return true

    const visionOn = this.deps.visionOn()
    const todo = Array.from({ length: total }, (_, i) => i + 1).filter((page) => {
      const status = reads.get(page)
      return !status || !(SETTLED.has(status) || (status === 'skipped' && !visionOn))
    })
    let done = total - todo.length
    progress({ done, total })
    let failures = 0

    for (const run of runsOf(todo, OCR_PAGES)) {
      if (stop()) return false
      let recognised: Map<number, string>
      try {
        const read = await pdf.ocr(file.path, run[0], run[run.length - 1])
        recognised = new Map(read.map((p) => [p.page, p.text]))
      } catch {
        // Recognition failed: these pages keep their embedded text.
        for (const page of run) {
          library.savePageRead(fileId, page, '', 'failed')
          progress({ done: ++done, total })
        }
        continue
      }
      for (const page of run) {
        if (stop()) return false
        const own = embedded.get(page) ?? ''
        const seen = recognised.get(page) ?? ''
        const kept = betterText(own, seen)
        let text = kept
        let status: PageReadStatus = 'read'
        if (needsVision(own, seen)) {
          if (!visionOn || failures >= MAX_FAILURES) status = 'skipped'
          else {
            const vision = await this.look(file.path, file.name, page).catch(() => null)
            if (vision) {
              text = vision
              status = 'vision'
              failures = 0
            } else {
              status = 'failed'
              failures++
            }
          }
        }
        // Nothing better than the embedded text: the stored page stays as it is.
        library.savePageRead(fileId, page, text === own.trim() ? '' : text, status)
        progress({ done: ++done, total })
      }
    }
    return true
  }

  /** The page as Markdown from the vision model, or null when the reply held nothing. */
  private async look(path: string, name: string, page: number): Promise<string | null> {
    const out = join(this.deps.tempDir, `slide-${process.pid}-${page}-${Date.now()}.jpg`)
    let base64: string
    try {
      await this.deps.pdf.render(path, page, out, PICTURE_SIDE)
      base64 = readFileSync(out).toString('base64')
    } finally {
      rmSync(out, { force: true })
    }
    let reply = ''
    await this.deps.backend.runTurn({
      systemPrompt: slidePrompt,
      job: { kind: 'file-read', label: tMain('main.engine.papers.job_read_slide') },
      text: `Page ${page} of "${name}".`,
      images: [{ mediaType: 'image/jpeg', base64 }],
      resumeId: null,
      model: this.deps.model ?? VISION_MODEL,
      effort: 'low',
      toolless: true,
      onText: (d) => {
        reply += d
      },
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    return visionText(reply)
  }
}

/** Pages grouped into runs of consecutive numbers, each at most `max` long. */
function runsOf(pages: number[], max: number): number[][] {
  const out: number[][] = []
  for (const p of pages) {
    const last = out.at(-1)
    if (last && p === last[last.length - 1] + 1 && last.length < max) last.push(p)
    else out.push([p])
  }
  return out
}
