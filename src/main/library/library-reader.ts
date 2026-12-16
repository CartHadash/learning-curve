/**
 * What the teacher's library tools do during a lesson: search the index (with chapter names, and
 * Spotlight's view of files not indexed yet), read pages (recognising a scanned page the moment it
 * is asked for), give a file's chapter map, and draw a page as a picture.
 */
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { LibraryRepo, StoredPage } from '../db/library-repo'
import { sectionFor, type OutlineEntry, type OutlineSource } from '../../core/library/contents'
import { looksScanned, type PageText } from '../../core/library/pages'
import { betterText } from '../../core/library/pictures'
import type { Hit } from '../../core/library/format'
import type { TurnImage } from '../engine/model-backend'

export interface ReaderDeps {
  repo: LibraryRepo
  pdf: {
    pages(file: string, from: number, to: number): Promise<PageText[]>
    ocr(file: string, from: number, to: number): Promise<PageText[]>
    render(
      file: string,
      page: number,
      out: string,
      longSide?: number
    ): Promise<{ width: number; height: number }>
  }
  /** Paths of PDFs in these folders whose text has the words (Spotlight). */
  spotlight: (query: string, folders: string[]) => Promise<string[]>
  /** Where a page picture is drawn before it is read and deleted. */
  tempDir: string
}

/** Consecutive page numbers grouped into runs: [3, 4, 5, 9] → [[3, 5], [9, 9]]. */
function runs(pages: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const p of [...pages].sort((a, b) => a - b)) {
    const last = out.at(-1)
    if (last && p === last[1] + 1) last[1] = p
    else out.push([p, p])
  }
  return out
}

export class LibraryReader {
  constructor(private readonly deps: ReaderDeps) {}

  async search(
    query: string,
    limit: number,
    fileIds?: number[]
  ): Promise<{ hits: Hit[]; unindexed: Array<{ fileId: number; name: string }> }> {
    const { repo } = this.deps
    const outlines = new Map<number, OutlineEntry[]>()
    const hits = repo.search(query, limit, fileIds).map((h) => {
      if (!outlines.has(h.fileId)) outlines.set(h.fileId, repo.getOutline(h.fileId).outline)
      return { ...h, section: sectionFor(outlines.get(h.fileId) ?? [], h.page) }
    })
    // Spotlight is only a stopgap for files the index hasn't reached yet.
    const waiting = repo
      .listFiles()
      .filter((f) => f.status === 'pending' && (!fileIds || fileIds.includes(f.id)))
    if (!waiting.length) return { hits, unindexed: [] }
    const mentioned = new Set(await this.deps.spotlight(query, repo.getFolders()))
    const unindexed = waiting
      .filter((f) => mentioned.has(f.path))
      .slice(0, 5)
      .map((f) => ({ fileId: f.id, name: f.name }))
    return { hits, unindexed }
  }

  async read(
    fileId: number,
    pages: number[]
  ): Promise<{ name: string; pages: StoredPage[] } | null> {
    const { repo, pdf } = this.deps
    const file = repo.getFile(fileId)
    if (!file) return null
    if (file.status === 'indexed') {
      for (const [from, to] of runs(repo.pendingScans(fileId, pages))) {
        try {
          repo.saveScans(fileId, from, to, await pdf.ocr(file.path, from, to))
        } catch {
          repo.failScans(fileId, from, to)
        }
      }
      return { name: file.name, pages: repo.readPages(fileId, pages) }
    }
    // Not indexed yet (or it failed before): read the few pages straight from the PDF.
    const out: StoredPage[] = []
    for (const [from, to] of runs(pages)) {
      try {
        for (const p of await pdf.pages(file.path, from, to)) {
          if (!looksScanned(p.text)) out.push({ ...p, scanned: false })
          else {
            const [ocr] = await pdf.ocr(file.path, p.page, p.page)
            // A title-only page keeps its own title unless the picture held clearly more.
            const text = betterText(p.text, ocr?.text ?? '')
            if (text) out.push({ page: p.page, text, scanned: text !== p.text.trim() })
          }
        }
      } catch {
        // an unreadable file or page: those pages are simply missing
      }
    }
    return { name: file.name, pages: out }
  }

  contents(
    fileId: number
  ): { name: string; outline: OutlineEntry[]; source: OutlineSource | null } | null {
    const file = this.deps.repo.getFile(fileId)
    return file ? { name: file.name, ...this.deps.repo.getOutline(fileId) } : null
  }

  /** One page as a JPEG, about 1,400 pixels on its longer side (roughly a photo's worth of tokens). */
  async view(fileId: number, page: number): Promise<{ name: string; image: TurnImage } | null> {
    const file = this.deps.repo.getFile(fileId)
    if (!file || page < 1 || (file.pages !== null && page > file.pages)) return null
    const out = join(this.deps.tempDir, `page-${fileId}-${page}-${Date.now()}.jpg`)
    try {
      await this.deps.pdf.render(file.path, page, out, 1400)
      return {
        name: file.name,
        image: { mediaType: 'image/jpeg', base64: readFileSync(out).toString('base64') }
      }
    } catch {
      return null
    } finally {
      rmSync(out, { force: true })
    }
  }
}
