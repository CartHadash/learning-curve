/**
 * Files he attaches to a lesson (PDFs, code and text). They can come from his library or from anywhere on his Mac; a
 * file the library hasn't read yet (or that changed) is read at once, since he is waiting for it.
 */
import { stat as fsStat } from 'node:fs/promises'
import type { LessonSource } from '../../core/types'
import type { LibraryRepo } from '../db/library-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import { isSourceFile } from '../../core/library/text-files'
import { tMain } from '../language/i18n'

const notASource = (): string => tMain('main.data.library.not_a_source')

export interface LessonSourcesDeps {
  sessions: SessionsRepo
  library: LibraryRepo
  indexer: { indexNow(fileId: number): Promise<void>; enqueue?(fileId: number): void }
  stat?: (path: string) => Promise<{ size: number; mtimeMs: number }>
}

export class LessonSources {
  constructor(private readonly deps: LessonSourcesDeps) {}

  list(sessionId: string): LessonSource[] {
    return this.deps.sessions.listSources(sessionId)
  }

  async attach(sessionId: string, paths: string[]): Promise<LessonSource[]> {
    if (paths.some((p) => !isSourceFile(p))) throw new Error(notASource())
    for (const path of paths) this.deps.sessions.addSource(sessionId, await this.addFile(path))
    return this.list(sessionId)
  }

  /**
   * Makes sure a file is in his library and read, now; returns its file id. `pdfOnly` is for past
   * papers and mark schemes, which are always PDFs.
   */
  async addFile(path: string, opts: { pdfOnly?: boolean } = {}): Promise<number> {
    const { id, fresh } = await this.upsert(path, opts)
    if (!fresh) await this.deps.indexer.indexNow(id)
    return id
  }

  /**
   * Like `addFile`, but returns the file id at once and leaves the reading to the indexer's
   * background queue (a big pack can take minutes). Wait on `LibraryIndexer.whenIndexed`.
   */
  async addFileQueued(path: string): Promise<number> {
    const { indexer } = this.deps
    const { id, fresh } = await this.upsert(path, {})
    if (!fresh) {
      if (indexer.enqueue) indexer.enqueue(id)
      else void indexer.indexNow(id).catch(() => undefined)
    }
    return id
  }

  /** The file's library row, made or refreshed; `fresh` when it is already read and unchanged. */
  private async upsert(
    path: string,
    opts: { pdfOnly?: boolean }
  ): Promise<{ id: number; fresh: boolean }> {
    const { library } = this.deps
    const stat = this.deps.stat ?? fsStat
    if (opts.pdfOnly && !/\.pdf$/i.test(path))
      throw new Error(tMain('main.data.library.past_paper_pdf'))
    if (!isSourceFile(path)) throw new Error(notASource())
    const { size, mtimeMs } = await stat(path)
    const known = library.findByPath(path)
    const fresh =
      known && known.status === 'indexed' && known.size === size && known.mtimeMs === mtimeMs
    // A file outside his library folders is kept with folder '' (see migration 9).
    const id = fresh ? known.id : library.upsertFile(known?.folder ?? '', { path, size, mtimeMs })
    return { id, fresh: !!fresh }
  }

  remove(sessionId: string, fileId: number): LessonSource[] {
    this.deps.sessions.removeSource(sessionId, fileId)
    return this.list(sessionId)
  }
}
