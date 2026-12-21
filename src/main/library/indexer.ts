/**
 * Keeps the library index up to date, politely: one file at a time, a few dozen pages per step,
 * with rests in between, through the background-priority PDFKit helper. It waits while the Mac is
 * on battery or running hot, and an unchanged file is never read twice.
 */
import { basename } from 'node:path'
import type { LibraryRepo, LibraryStats } from '../db/library-repo'
import { diffLibrary, type FolderScan, type FoundFile } from '../../core/library/query'
import { looksScanned, pageChunks, type PageText } from '../../core/library/pages'
import { findContents } from '../../core/library/contents'
import { PdfTextError, type OcrMode, type PdfInfo } from './pdftext'

import type { PauseReason } from '../../core/library/power'
import { tMain } from '../language/i18n'
export type { PauseReason }

export interface IndexerStatus extends LibraryStats {
  state:
    | 'idle'
    | 'scanning'
    | 'indexing'
    | 'reading-scans'
    | 'paused-battery'
    | 'paused-low-power'
    | 'paused-heat'
  /** The file being read now. */
  current?: string
}

export interface IndexerDeps {
  repo: LibraryRepo
  pdf: {
    info(file: string, signal?: AbortSignal): Promise<PdfInfo>
    pages(file: string, from: number, to: number, signal?: AbortSignal): Promise<PageText[]>
    ocr(
      file: string,
      from: number,
      to: number,
      signal?: AbortSignal,
      mode?: OcrMode
    ): Promise<PageText[]>
  }
  scan: (folder: string) => Promise<FolderScan>
  power: { paused(): PauseReason | null | Promise<PauseReason | null> }
  emit: (s: IndexerStatus) => void
  /** Pages read per helper call. */
  chunkPages?: number
  /** Scanned pages read by OCR per helper call (each takes about a second). */
  ocrPages?: number
  /** A pause between steps (and, while paused, between checks). */
  rest?: (ms: number) => Promise<void>
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export class LibraryIndexer {
  private running: Promise<void> | null = null
  private again = false
  /** One controller per read in progress (a pass or an indexNow), so Stop can end just those. */
  private readonly live = new Set<AbortController>()
  /** The app is quitting: nothing is read any more. */
  private closed = false
  private state: IndexerStatus['state'] = 'idle'
  private current: string | undefined
  /** He pressed Read now: ignore the pause rules until this pass ends. */
  private override = false
  /** A pass is in progress (however it was started). */
  private passing = false
  /** What the pass itself is doing, apart from any attachment read shown over it. */
  private passState: IndexerStatus['state'] = 'idle'
  private passCurrent: string | undefined
  /** Attachment reads (indexNow) in progress. */
  private attachReads = 0
  /** Files queued with `enqueue`, read one after another. */
  private queued: Promise<void> = Promise.resolve()
  /** Files queued and not yet read: a waiter waits for the new read, not an old error. */
  private readonly pending = new Set<number>()
  /** Callers waiting in `whenIndexed`, per file. */
  private readonly waiters = new Map<
    number,
    Array<{ resolve: () => void; reject: (e: Error) => void }>
  >()

  constructor(private readonly deps: IndexerDeps) {}

  status(): IndexerStatus {
    return { ...this.deps.repo.stats(), state: this.state, current: this.current }
  }

  /** Starts a pass (or queues one more if a pass is already running). */
  start(): void {
    if (this.closed) return
    if (this.running || this.passing) {
      this.again = true
      return
    }
    this.running = (async () => {
      do {
        this.again = false
        try {
          await this.runOnce()
        } catch {
          // stopped, or an unexpected error: the next start() tries again
        }
      } while (this.again && !this.closed)
      this.running = null
    })()
  }

  /** Quitting: ends whatever is reading, for good. */
  stop(): void {
    this.closed = true
    this.again = false
    for (const c of this.live) c.abort()
    this.rejectWaiters()
  }

  /**
   * Stop: ends the reading now, whatever it is (a pass, OCR, or a file attached to a lesson). The
   * indexer keeps working: the next start, readNow or indexNow reads normally. A file stopped
   * half-way stays unread and is read in full next time.
   */
  stopReading(): void {
    if (this.closed) return
    this.again = false
    this.override = false
    for (const c of this.live) c.abort()
    this.live.clear()
    this.rejectWaiters()
    this.passState = 'idle'
    this.passCurrent = undefined
    this.current = undefined
    this.set('idle')
  }

  /** Reads now even if the Mac is low on battery, in Low Power Mode or warm (until this pass ends). */
  readNow(): void {
    if (this.closed) return
    this.override = true
    this.start()
  }

  /**
   * One full pass: scan the folders, index the text of whatever is new or changed, then read the
   * scanned pages by OCR, which is slower, so every file is searchable by its text first.
   */
  async runOnce(): Promise<void> {
    if (this.closed) return
    const ctl = new AbortController()
    this.live.add(ctl)
    this.passing = true
    try {
      await this.pass(ctl.signal)
    } finally {
      this.passing = false
      this.passState = 'idle'
      this.passCurrent = undefined
      this.override = false
      this.live.delete(ctl)
      // Stopped by him (not by quitting): the status goes back to idle, whatever it was doing.
      if (ctl.signal.aborted && !this.closed && !this.passing) {
        this.current = undefined
        if (this.state !== 'idle') this.set('idle')
      }
    }
  }

  private async pass(signal: AbortSignal): Promise<void> {
    const { repo } = this.deps
    const rest = this.deps.rest ?? sleep
    this.setPass('scanning')
    const folders = repo.getFolders()
    // Files attached to lessons from outside his folders (folder '') are never removed by a pass.
    const known = repo.listFiles().filter((f) => f.folder !== '')
    const found: Array<FoundFile & { folder: string }> = []
    const unreadable: string[] = []
    for (const folder of folders) {
      const scan = await this.deps.scan(folder)
      for (const f of scan.files) found.push({ ...f, folder })
      unreadable.push(...scan.unreadable)
    }
    if (signal.aborted) return
    // Files in folders he removed disappear too, because they are no longer found. Files in a
    // folder that couldn't be read this time (an unplugged drive) stay until it can be read.
    const { toIndex, toRemove } = diffLibrary(known, found, unreadable)
    repo.removeFiles(toRemove)
    const queue = toIndex.map((f) => ({
      ...f,
      id: repo.upsertFile((f as FoundFile & { folder: string }).folder, f)
    }))

    for (const file of queue) {
      // The wait names the file it is waiting to read.
      this.passCurrent = basename(file.path)
      await this.waitForGoodConditions(rest, signal)
      if (signal.aborted) return
      // Attached to a lesson and read already while this pass was waiting.
      if (repo.getFile(file.id)?.status === 'indexed') continue
      this.setPass('indexing')
      if (
        !(await this.indexFile(file, signal, () => this.waitForGoodConditions(rest, signal), rest))
      )
        return
      if (signal.aborted) return
      this.setPass('indexing')
      await rest(250)
    }

    for (;;) {
      // Nothing left to read: the pass ends without waiting for good power conditions.
      const next = repo.nextScanRun(this.deps.ocrPages ?? 4)
      if (!next) break
      this.passCurrent = basename(next.path)
      await this.waitForGoodConditions(rest, signal)
      if (signal.aborted) return
      // A page may have been read for the teacher while this pass was waiting.
      const run = repo.nextScanRun(this.deps.ocrPages ?? 4)
      if (!run) break
      this.passCurrent = basename(run.path)
      this.setPass('reading-scans')
      try {
        // Fast recognition in the background (a tenth of the CPU); a page the teacher asks for
        // before this reaches it is read accurately instead.
        const read = await this.deps.pdf.ocr(run.path, run.from, run.to, signal, 'fast')
        repo.saveScans(run.fileId, run.from, run.to, read)
      } catch {
        if (signal.aborted) return
        repo.failScans(run.fileId, run.from, run.to)
      }
      if (signal.aborted) return
      await rest(250)
    }
    this.passCurrent = undefined
    this.setPass('idle')
  }

  /**
   * Reads one file now, whatever the power state: he attached it to a lesson and is waiting for it.
   * Only its text and chapter map; scanned pages are left to the background pass (or read on demand).
   */
  async indexNow(fileId: number): Promise<void> {
    if (this.closed) return
    const file = this.deps.repo.getFile(fileId)
    if (!file) return
    const ctl = new AbortController()
    this.live.add(ctl)
    this.attachReads++
    this.current = basename(file.path)
    this.set('indexing')
    try {
      await this.indexFile(
        file,
        ctl.signal,
        async () => undefined,
        async () => undefined
      )
    } finally {
      this.live.delete(ctl)
      this.attachReads--
      // Stopped: the status is already idle. Otherwise show what is really still going on.
      if (!ctl.signal.aborted && this.attachReads === 0) {
        if (this.passing) {
          this.current = this.passCurrent
          this.set(this.passState)
        } else {
          this.current = undefined
          this.set('idle')
        }
      }
    }
  }

  /**
   * Reads a file in the background, after any file queued before it; returns at once. Like
   * `indexNow` it ignores the power rules (he added the file and wants it prepared).
   */
  enqueue(fileId: number): void {
    this.pending.add(fileId)
    this.queued = this.queued
      .then(() => this.indexNow(fileId))
      .catch(() => undefined)
      .then(() => {
        this.pending.delete(fileId)
        // A read that never ran (the app is quitting, the file is gone) still answers its waiters.
        if (!this.waiters.has(fileId)) return
        const file = this.deps.repo.getFile(fileId)
        if (file?.status === 'indexed') this.settle(fileId, null)
        else if (file?.status === 'error')
          this.settle(fileId, file.error ?? tMain('main.data.library.unreadable'))
        else this.settle(fileId, tMain('main.data.library.read_stopped'))
      })
  }

  /** Resolves once the file is read (at once if it already is); rejects with its read error. */
  whenIndexed(fileId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const file = this.deps.repo.getFile(fileId)
      if (!file) return reject(new Error(tMain('main.data.library.unreadable')))
      if (file.status === 'indexed') return resolve()
      if (file.status === 'error' && !this.pending.has(fileId))
        return reject(new Error(file.error ?? tMain('main.data.library.unreadable')))
      this.waiters.set(fileId, [...(this.waiters.get(fileId) ?? []), { resolve, reject }])
    })
  }

  /** Tells the callers waiting on this file how its read ended. */
  private settle(fileId: number, error: string | null): void {
    const list = this.waiters.get(fileId)
    if (!list) return
    this.waiters.delete(fileId)
    for (const w of list) {
      if (error === null) w.resolve()
      else w.reject(new Error(error))
    }
  }

  /** Reading was stopped: nobody waits for files that will not be read now. */
  private rejectWaiters(): void {
    for (const id of [...this.waiters.keys()])
      this.settle(id, tMain('main.data.library.read_stopped'))
  }

  /** Text, scanned-page list and chapter map of one file. False if the pass was stopped. */
  private async indexFile(
    file: { id: number; path: string },
    signal: AbortSignal,
    wait: () => Promise<void>,
    rest: (ms: number) => Promise<void>
  ): Promise<boolean> {
    const { repo } = this.deps
    try {
      const { pages, outline } = await this.deps.pdf.info(file.path, signal)
      repo.clearPages(file.id)
      const scanned: number[] = []
      for (const [from, to] of pageChunks(pages, this.deps.chunkPages ?? 40)) {
        await wait()
        if (signal.aborted) return false
        const read = await this.deps.pdf.pages(file.path, from, to, signal)
        repo.addPages(file.id, read)
        // Only a PDF page can be a picture of text still to recognise: a short code page is just
        // short, and a photo's text is already recognised.
        if (/\.pdf$/i.test(file.path))
          for (const p of read) if (looksScanned(p.text)) scanned.push(p.page)
        await rest(30)
      }
      repo.addScans(file.id, scanned)
      if (outline.length) repo.setOutline(file.id, outline, 'bookmarks')
      else {
        const fromContents = findContents((n) => repo.readPages(file.id, [n])[0]?.text, pages)
        repo.setOutline(file.id, fromContents, 'contents')
      }
      repo.setFileIndexed(file.id, pages)
      this.settle(file.id, null)
    } catch (e) {
      if (signal.aborted) return false
      const message = e instanceof PdfTextError ? e.message : tMain('main.data.library.unreadable')
      repo.setFileError(file.id, message)
      this.settle(file.id, message)
    }
    return true
  }

  private async waitForGoodConditions(
    rest: (ms: number) => Promise<void>,
    signal: AbortSignal
  ): Promise<void> {
    for (;;) {
      if (this.override || signal.aborted) return
      const reason = await this.deps.power.paused()
      if (!reason || this.override || signal.aborted) return
      this.setPass(`paused-${reason}`)
      // Stop ends the wait at once instead of after the rest.
      let onAbort: (() => void) | undefined
      try {
        await Promise.race([
          rest(30_000),
          new Promise<void>((res) => {
            onAbort = () => res()
            signal.addEventListener('abort', onAbort, { once: true })
          })
        ])
      } finally {
        if (onAbort) signal.removeEventListener('abort', onAbort)
      }
    }
  }

  private setPass(state: IndexerStatus['state']): void {
    this.passState = state
    this.current = this.passCurrent
    this.set(state)
  }

  private set(state: IndexerStatus['state']): void {
    this.state = state
    this.deps.emit(this.status())
  }
}
