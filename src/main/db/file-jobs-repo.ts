import type { Db } from './connection'
import type { FileJob, FileKind, JobStage, LabellerName } from '../../core/pipeline/types'

type Row = Record<string, unknown>
export type FileJobPatch = Partial<Omit<FileJob, 'fileId' | 'updatedAt'>>

const toJob = (r: Row): FileJob => ({
  fileId: r.file_id as number,
  subjectId: (r.subject_id as string | null) ?? null,
  kind: r.kind as FileKind,
  kindChosen: r.kind_chosen === 1,
  stage: r.stage as JobStage,
  done: r.done as number,
  total: r.total as number,
  error: (r.error as string | null) ?? null,
  schemeFileId: (r.scheme_file_id as number | null) ?? null,
  pastPaperId: (r.past_paper_id as number | null) ?? null,
  unsplitPages: JSON.parse((r.unsplit_pages as string) || '[]') as number[],
  unlabelled: r.unlabelled as number,
  estimate: typeof r.estimate === 'string' ? (JSON.parse(r.estimate) as FileJob['estimate']) : null,
  labelledBy: (r.labelled_by as LabellerName | null) ?? null,
  updatedAt: r.updated_at as string
})

/** A fresh job's values, before any patch. */
const BLANK: Omit<FileJob, 'fileId' | 'updatedAt'> = {
  subjectId: null,
  kind: 'other',
  kindChosen: false,
  stage: 'read',
  done: 0,
  total: 0,
  error: null,
  schemeFileId: null,
  pastPaperId: null,
  unsplitPages: [],
  unlabelled: 0,
  estimate: null,
  labelledBy: null
}

/** One stored job per library file: what the file is and how far its preparation got. */
export class FileJobsRepo {
  constructor(private readonly db: Db) {}

  get(fileId: number): FileJob | null {
    const r = this.db.prepare('SELECT * FROM file_jobs WHERE file_id = ?').get(fileId) as
      Row | undefined
    return r ? toJob(r) : null
  }

  list(): FileJob[] {
    return (this.db.prepare('SELECT * FROM file_jobs ORDER BY file_id').all() as Row[]).map(toJob)
  }

  /** Jobs still to run: everything not done, failed or waiting for him. */
  unfinished(): FileJob[] {
    return (
      this.db
        .prepare(
          `SELECT * FROM file_jobs WHERE stage NOT IN ('done', 'failed', 'waiting') ORDER BY file_id`
        )
        .all() as Row[]
    ).map(toJob)
  }

  /** Creates the file's job, or changes only the given fields of the one it has. */
  upsert(fileId: number, patch: FileJobPatch): FileJob {
    const j = { ...BLANK, ...(this.get(fileId) ?? {}), ...patch }
    let at = new Date().toISOString()
    const before = this.get(fileId)?.updatedAt
    // Two writes in the same millisecond still read as a change.
    if (before && at <= before) at = new Date(Date.parse(before) + 1).toISOString()
    this.db
      .prepare(
        `INSERT INTO file_jobs (file_id, subject_id, kind, kind_chosen, stage, done, total, error,
           scheme_file_id, past_paper_id, unsplit_pages, unlabelled, estimate, labelled_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(file_id) DO UPDATE SET subject_id = excluded.subject_id, kind = excluded.kind,
           kind_chosen = excluded.kind_chosen, stage = excluded.stage, done = excluded.done,
           total = excluded.total, error = excluded.error, scheme_file_id = excluded.scheme_file_id,
           past_paper_id = excluded.past_paper_id, unsplit_pages = excluded.unsplit_pages,
           unlabelled = excluded.unlabelled, estimate = excluded.estimate,
           labelled_by = excluded.labelled_by,
           updated_at = excluded.updated_at`
      )
      .run(
        fileId,
        j.subjectId,
        j.kind,
        j.kindChosen ? 1 : 0,
        j.stage,
        j.done,
        j.total,
        j.error,
        j.schemeFileId,
        j.pastPaperId,
        JSON.stringify(j.unsplitPages),
        j.unlabelled,
        j.estimate ? JSON.stringify(j.estimate) : null,
        j.labelledBy,
        at
      )
    return this.get(fileId)!
  }

  remove(fileId: number): void {
    this.db.prepare('DELETE FROM file_jobs WHERE file_id = ?').run(fileId)
  }
}
