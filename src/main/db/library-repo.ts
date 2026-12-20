/**
 * The library index: which PDFs are in his library folders, and the text of every page in an FTS5
 * full-text table. Only text extracted on his Mac is stored here; the files themselves are never
 * changed or copied.
 */
import { basename } from 'node:path'
import { transaction, type Db } from './connection'
import { FileJobsRepo } from './file-jobs-repo'
import type { FoundFile, KnownFile } from '../../core/library/query'
import { ftsQuery } from '../../core/library/query'
import type { PageText } from '../../core/library/pages'
import type { OutlineEntry, OutlineSource } from '../../core/library/contents'
import { betterText } from '../../core/library/pictures'

/** A page's text, and whether it was recognised from a scan (so it may have misread words). */
export interface StoredPage extends PageText {
  scanned: boolean
}

export interface LibraryFile extends KnownFile {
  id: number
  folder: string
  name: string
  pages: number | null
  error: string | null
  /** When it was last read into the index; null while it waits. */
  indexedAt: string | null
}

export interface SearchHit {
  fileId: number
  name: string
  path: string
  page: number
  snippet: string
}

export interface LibraryStats {
  files: number
  indexed: number
  pending: number
  errors: number
  pages: number
  /** Scanned pages still to be read by OCR, and pages already read that way. */
  scansPending: number
  scansDone: number
}

type Row = Record<string, unknown>

/**
 * How a page of a picture-heavy file was read: `read` by text recognition on the Mac (no maths or
 * graph to look at), `vision` by the vision model, `failed` when the vision model could not (the
 * recognised text is kept), `skipped` when it was wanted but switched off (tried again later).
 */
export type PageReadStatus = 'read' | 'vision' | 'failed' | 'skipped'

const FOLDERS_KEY = 'library.folders'

export class LibraryRepo {
  constructor(private readonly db: Db) {}

  getFolders(): string[] {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(FOLDERS_KEY) as
      Row | undefined
    return r ? (JSON.parse(r.value as string) as string[]) : []
  }

  setFolders(folders: string[]): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(FOLDERS_KEY, JSON.stringify(folders))
  }

  listFiles(folder?: string): LibraryFile[] {
    const rows = (
      folder
        ? this.db.prepare('SELECT * FROM library_files WHERE folder = ? ORDER BY path').all(folder)
        : this.db.prepare('SELECT * FROM library_files ORDER BY path').all()
    ) as Row[]
    return rows.map((r) => ({
      id: r.id as number,
      folder: r.folder as string,
      path: r.path as string,
      name: basename(r.path as string),
      size: r.size as number,
      mtimeMs: r.mtime_ms as number,
      pages: (r.pages as number | null) ?? null,
      status: r.status as KnownFile['status'],
      error: (r.error as string | null) ?? null,
      indexedAt: (r.indexed_at as string | null) ?? null
    }))
  }

  /** Records a file as waiting to be indexed (new, or changed since it was last read). */
  upsertFile(folder: string, f: FoundFile): number {
    this.db
      .prepare(
        `INSERT INTO library_files (folder, path, size, mtime_ms, status) VALUES (?, ?, ?, ?, 'pending')
         ON CONFLICT(path) DO UPDATE SET folder = excluded.folder, size = excluded.size,
           mtime_ms = excluded.mtime_ms, status = 'pending', error = NULL`
      )
      .run(folder, f.path, f.size, f.mtimeMs)
    return (this.db.prepare('SELECT id FROM library_files WHERE path = ?').get(f.path) as Row)
      .id as number
  }

  removeFiles(paths: string[]): void {
    const find = this.db.prepare('SELECT id FROM library_files WHERE path = ?')
    const attached = this.db.prepare('SELECT 1 FROM session_sources WHERE file_id = ? LIMIT 1')
    for (const p of paths) {
      const r = find.get(p) as Row | undefined
      if (!r) continue
      // A file a lesson uses stays, as a file outside his folders, when its folder is removed.
      if (attached.get(r.id as number)) {
        this.db.prepare("UPDATE library_files SET folder = '' WHERE id = ?").run(r.id as number)
        continue
      }
      this.clearPages(r.id as number)
      // Ids are reused: a run marked done would stop the next file with this id being read.
      this.db
        .prepare("DELETE FROM graph_runs WHERE kind = 'file' AND source_id = ?")
        .run(String(r.id))
      this.db.prepare('DELETE FROM library_files WHERE id = ?').run(r.id as number)
    }
  }

  /**
   * Takes one imported file out of the library (v0.3.0): its job, its past paper and questions,
   * its sections, the ideas only it taught and its row. The file on disk is never touched.
   * A file a lesson uses stays as a row outside his folders, with its text, so that lesson still
   * reads it (same rule as `removeFiles`); everything that made it an imported file is gone.
   */
  removeDocument(fileId: number): void {
    transaction(this.db, () => {
      new FileJobsRepo(this.db).remove(fileId)
      // Another file's markscheme link to this one goes; the paper or job itself stays.
      this.db
        .prepare('UPDATE file_jobs SET scheme_file_id = NULL WHERE scheme_file_id = ?')
        .run(fileId)
      this.db
        .prepare('UPDATE past_papers SET markscheme_file_id = NULL WHERE markscheme_file_id = ?')
        .run(fileId)
      // Papers made from its questions keep their own copy but forget the link (there is no
      // foreign key): question ids are reused, and a stale link would show another paper's
      // picture and write his marks onto another question.
      this.db
        .prepare(
          `UPDATE paper_questions SET past_question_id = NULL WHERE past_question_id IN
             (SELECT q.id FROM past_questions q JOIN past_papers p ON p.id = q.past_paper_id
              WHERE p.file_id = ?)`
        )
        .run(fileId)
      // The paper's questions go with it (ON DELETE CASCADE).
      this.db.prepare('DELETE FROM past_papers WHERE file_id = ?').run(fileId)
      this.db.prepare('DELETE FROM file_sections WHERE file_id = ?').run(fileId)
      this.removeFileIdeas(fileId)
      // Its idea run goes too: ids are reused, and a run marked done would stop a new file (or
      // this one imported again) from ever being read for ideas.
      this.db
        .prepare("DELETE FROM graph_runs WHERE kind = 'file' AND source_id = ?")
        .run(String(fileId))
      if (this.db.prepare('SELECT 1 FROM session_sources WHERE file_id = ? LIMIT 1').get(fileId)) {
        this.db.prepare("UPDATE library_files SET folder = '' WHERE id = ?").run(fileId)
        return
      }
      this.clearPages(fileId)
      this.db.prepare('DELETE FROM library_files WHERE id = ?').run(fileId)
    })
  }

  /** Forgets the file as the source of ideas; an idea with no other source goes with it. */
  private removeFileIdeas(fileId: number): void {
    const key = String(fileId)
    const ideas = (
      this.db
        .prepare(
          "SELECT proposition_id AS id FROM provenance WHERE kind = 'file' AND source_id = ?"
        )
        .all(key) as Row[]
    ).map((r) => r.id as number)
    this.db.prepare("DELETE FROM provenance WHERE kind = 'file' AND source_id = ?").run(key)
    for (const id of ideas) {
      if (this.db.prepare('SELECT 1 FROM provenance WHERE proposition_id = ? LIMIT 1').get(id))
        continue
      // Chains the idea is part of go with it; it is not remembered, so the file can come back.
      this.db
        .prepare(
          'DELETE FROM chains WHERE conclusion_id = ? OR id IN (SELECT chain_id FROM chain_premises WHERE proposition_id = ?)'
        )
        .run(id, id)
      this.db.prepare('DELETE FROM propositions WHERE id = ?').run(id)
    }
  }

  clearPages(fileId: number): void {
    this.db.prepare('DELETE FROM library_pages WHERE file_id = ?').run(fileId)
    this.db.prepare('DELETE FROM library_scans WHERE file_id = ?').run(fileId)
    this.db.prepare('DELETE FROM page_reads WHERE file_id = ?').run(fileId)
  }

  /** How each page of a picture-heavy file was read so far (page → status). */
  pageReads(fileId: number): Map<number, PageReadStatus> {
    const rows = this.db
      .prepare('SELECT page, status FROM page_reads WHERE file_id = ?')
      .all(fileId) as Row[]
    return new Map(rows.map((r) => [r.page as number, r.status as PageReadStatus]))
  }

  /**
   * Stores a page's text as read from its picture, replacing what it had, and how it was read.
   * Its scan row (if any) is marked done, so the background recognition never overwrites it.
   */
  savePageRead(fileId: number, page: number, text: string, status: PageReadStatus): void {
    this.db.exec('BEGIN')
    try {
      if (text.trim()) {
        this.db
          .prepare('DELETE FROM library_pages WHERE file_id = ? AND page = ?')
          .run(fileId, page)
        this.db
          .prepare('INSERT INTO library_pages (body, file_id, page) VALUES (?, ?, ?)')
          .run(text, fileId, page)
      }
      this.db
        .prepare("UPDATE library_scans SET status = 'done' WHERE file_id = ? AND page = ?")
        .run(fileId, page)
      this.db
        .prepare(
          `INSERT INTO page_reads (file_id, page, status) VALUES (?, ?, ?)
           ON CONFLICT(file_id, page) DO UPDATE SET status = excluded.status`
        )
        .run(fileId, page, status)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** Pages with (next to) no text, to be read later by OCR. */
  addScans(fileId: number, pages: number[]): void {
    const insert = this.db.prepare(
      "INSERT OR IGNORE INTO library_scans (file_id, page, status) VALUES (?, ?, 'pending')"
    )
    for (const page of pages) insert.run(fileId, page)
  }

  /** The next run of consecutive scanned pages (at most `max`) of one indexed file, or null. */
  nextScanRun(max: number): { fileId: number; path: string; from: number; to: number } | null {
    const rows = this.db
      .prepare(
        `SELECT s.file_id AS fileId, s.page AS page, f.path AS path
         FROM library_scans s JOIN library_files f ON f.id = s.file_id
         WHERE s.status = 'pending' AND f.status = 'indexed'
         ORDER BY s.file_id, s.page LIMIT ?`
      )
      .all(max) as Row[]
    if (!rows.length) return null
    const fileId = rows[0].fileId as number
    const from = rows[0].page as number
    let to = from
    for (const r of rows.slice(1)) {
      if (r.fileId !== fileId || r.page !== to + 1) break
      to++
    }
    return { fileId, path: rows[0].path as string, from, to }
  }

  /** Stores OCR text for pages from…to (replacing what little text they had) and marks them read. */
  saveScans(fileId: number, from: number, to: number, pages: PageText[]): void {
    const byPage = new Map(pages.map((p) => [p.page, p.text]))
    const current = this.db.prepare('SELECT body FROM library_pages WHERE file_id = ? AND page = ?')
    const remove = this.db.prepare('DELETE FROM library_pages WHERE file_id = ? AND page = ?')
    const insert = this.db.prepare(
      'INSERT INTO library_pages (body, file_id, page) VALUES (?, ?, ?)'
    )
    const mark = this.db.prepare(
      "UPDATE library_scans SET status = 'done' WHERE file_id = ? AND page = ?"
    )
    this.db.exec('BEGIN')
    try {
      for (let page = from; page <= to; page++) {
        const read = byPage.get(page)?.trim()
        // A title-only page keeps its own title unless the picture held clearly more.
        const before = (current.get(fileId, page) as Row | undefined)?.body as string | undefined
        const text = read && before ? betterText(before, read) : read
        if (text && text !== before) {
          remove.run(fileId, page)
          insert.run(text, fileId, page)
        }
        mark.run(fileId, page)
      }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** OCR failed for these pages: don't try them again until the file changes. */
  failScans(fileId: number, from: number, to: number): void {
    this.db
      .prepare(
        "UPDATE library_scans SET status = 'failed' WHERE file_id = ? AND page BETWEEN ? AND ?"
      )
      .run(fileId, from, to)
  }

  /** Which of these pages are scans still waiting for OCR. */
  pendingScans(fileId: number, pages: number[]): number[] {
    const get = this.db.prepare(
      "SELECT 1 FROM library_scans WHERE file_id = ? AND page = ? AND status = 'pending'"
    )
    return pages.filter((p) => get.get(fileId, p))
  }

  setOutline(fileId: number, outline: OutlineEntry[], source: OutlineSource | null): void {
    this.db
      .prepare('UPDATE library_files SET outline = ?, outline_source = ? WHERE id = ?')
      .run(outline.length ? JSON.stringify(outline) : null, outline.length ? source : null, fileId)
  }

  getOutline(fileId: number): { outline: OutlineEntry[]; source: OutlineSource | null } {
    const r = this.db
      .prepare('SELECT outline, outline_source FROM library_files WHERE id = ?')
      .get(fileId) as Row | undefined
    if (!r?.outline) return { outline: [], source: null }
    return {
      outline: JSON.parse(r.outline as string) as OutlineEntry[],
      source: r.outline_source as OutlineSource
    }
  }

  addPages(fileId: number, pages: PageText[]): void {
    const insert = this.db.prepare(
      'INSERT INTO library_pages (body, file_id, page) VALUES (?, ?, ?)'
    )
    this.db.exec('BEGIN')
    try {
      for (const p of pages) if (p.text.trim()) insert.run(p.text, fileId, p.page)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  setFileIndexed(fileId: number, pages: number): void {
    this.db
      .prepare(
        "UPDATE library_files SET status = 'indexed', pages = ?, error = NULL, indexed_at = ? WHERE id = ?"
      )
      .run(pages, new Date().toISOString(), fileId)
  }

  setFileError(fileId: number, error: string): void {
    this.db
      .prepare("UPDATE library_files SET status = 'error', error = ? WHERE id = ?")
      .run(error, fileId)
  }

  /** The best-matching pages for a query (only in these files, if given), with a short snippet each. */
  search(text: string, limit: number, fileIds?: number[]): SearchHit[] {
    const q = ftsQuery(text)
    if (!q) return []
    if (fileIds && !fileIds.length) return []
    // The ids are numbers from our own table, so writing them into the query is safe.
    const only = fileIds ? `AND p.file_id IN (${fileIds.map((n) => Math.trunc(n)).join(',')})` : ''
    let rows: Row[]
    try {
      rows = this.db
        .prepare(
          `SELECT p.file_id AS fileId, p.page AS page, f.path AS path,
                snippet(library_pages, 0, '«', '»', '…', 24) AS snippet
         FROM library_pages p JOIN library_files f ON f.id = p.file_id
         WHERE library_pages MATCH ? ${only} ORDER BY bm25(library_pages) LIMIT ?`
        )
        .all(q, limit) as Row[]
    } catch {
      return [] // a query FTS5 can't parse finds nothing rather than breaking the lesson
    }
    return rows.map((r) => ({
      fileId: r.fileId as number,
      page: r.page as number,
      path: r.path as string,
      name: basename(r.path as string),
      snippet: (r.snippet as string).replace(/\s+/g, ' ').trim()
    }))
  }

  getFile(fileId: number): LibraryFile | null {
    return this.listFiles().find((f) => f.id === fileId) ?? null
  }

  findByPath(path: string): LibraryFile | null {
    return this.listFiles().find((f) => f.path === path) ?? null
  }

  readPages(fileId: number, pages: number[]): StoredPage[] {
    const get = this.db.prepare('SELECT body FROM library_pages WHERE file_id = ? AND page = ?')
    const scan = this.db.prepare(
      "SELECT 1 FROM library_scans WHERE file_id = ? AND page = ? AND status = 'done'"
    )
    const out: StoredPage[] = []
    for (const page of pages) {
      const r = get.get(fileId, page) as Row | undefined
      if (r) out.push({ page, text: r.body as string, scanned: Boolean(scan.get(fileId, page)) })
    }
    return out
  }

  /** Counts per library folder. */
  folderSummary(): Array<{
    path: string
    files: number
    indexed: number
    errors: number
    pages: number
  }> {
    const get = this.db.prepare(
      `SELECT COUNT(*) AS files, SUM(status = 'indexed') AS indexed, SUM(status = 'error') AS errors,
              COALESCE(SUM(CASE WHEN status = 'indexed' THEN pages END), 0) AS pages
       FROM library_files WHERE folder = ?`
    )
    return this.getFolders().map((path) => {
      const r = get.get(path) as Row
      return {
        path,
        files: Number(r.files ?? 0),
        indexed: Number(r.indexed ?? 0),
        errors: Number(r.errors ?? 0),
        pages: Number(r.pages ?? 0)
      }
    })
  }

  errorFiles(limit: number): Array<{ name: string; path: string; error: string }> {
    return (
      this.db
        .prepare(
          "SELECT path, error FROM library_files WHERE status = 'error' ORDER BY id DESC LIMIT ?"
        )
        .all(limit) as Row[]
    ).map((r) => ({
      name: basename(r.path as string),
      path: r.path as string,
      error: r.error as string
    }))
  }

  stats(): LibraryStats {
    const r = this.db
      .prepare(
        `SELECT COUNT(*) AS files,
                SUM(status = 'indexed') AS indexed,
                SUM(status = 'pending') AS pending,
                SUM(status = 'error') AS errors,
                COALESCE(SUM(CASE WHEN status = 'indexed' THEN pages END), 0) AS pages
         FROM library_files`
      )
      .get() as Row
    const scans = this.db
      .prepare(
        `SELECT SUM(status = 'pending') AS pending, SUM(status = 'done') AS done FROM library_scans`
      )
      .get() as Row
    return {
      files: Number(r.files ?? 0),
      indexed: Number(r.indexed ?? 0),
      pending: Number(r.pending ?? 0),
      errors: Number(r.errors ?? 0),
      pages: Number(r.pages ?? 0),
      scansPending: Number(scans.pending ?? 0),
      scansDone: Number(scans.done ?? 0)
    }
  }
}
