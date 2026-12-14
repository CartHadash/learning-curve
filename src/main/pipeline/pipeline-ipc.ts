/**
 * The file pipeline's requests: add files, list their jobs, and his choices on each row.
 */
import { ipcMain } from 'electron'
import { isAbsolute } from 'node:path'
import { isSourceFile } from '../../core/library/text-files'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { FileJobsRepo } from '../db/file-jobs-repo'
import type { LibraryRepo } from '../db/library-repo'
import type { FileKind } from '../../core/pipeline/types'
import type { FilePipeline } from './file-pipeline'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const KINDS: readonly FileKind[] = ['paper', 'bank', 'scheme', 'other']
/** Most files one add takes. */
const MAX_PATHS = 100

const fileIdOf = (p: unknown): number => {
  if (!isObject(p) || !Number.isInteger(p.fileId)) throw new Error('A file id is needed.')
  return p.fileId as number
}

export function registerPipelineHandlers(deps: {
  pipeline: Pick<FilePipeline, 'add' | 'set' | 'approve' | 'retry'>
  jobs: FileJobsRepo
  library: LibraryRepo
  subjectName: (subjectId: string) => string | null
  /** How many questions a past paper row holds. */
  questionsIn: (pastPaperId: number) => number
}): void {
  const { pipeline, jobs, library } = deps

  handle('pipeline:add', (p) => {
    const paths = isObject(p) && Array.isArray(p.paths) ? p.paths : []
    if (!paths.length || paths.length > MAX_PATHS || paths.some((x) => typeof x !== 'string'))
      throw new Error(`Choose between 1 and ${MAX_PATHS} files.`)
    if ((paths as string[]).some((x) => !isAbsolute(x) || !isSourceFile(x)))
      throw new Error('Only PDFs and code or text files can be added.')
    return pipeline.add(paths as string[])
  })

  handle('pipeline:list', () => {
    const files = new Map(library.listFiles().map((f) => [f.id, f]))
    return jobs.list().map((j) => ({
      ...j,
      name: files.get(j.fileId)?.name ?? '',
      pages: files.get(j.fileId)?.pages ?? null,
      subjectName: j.subjectId ? deps.subjectName(j.subjectId) : null,
      questions: j.pastPaperId === null ? 0 : deps.questionsIn(j.pastPaperId)
    }))
  })

  handle('pipeline:set', (p) => {
    const fileId = fileIdOf(p)
    const q = p as Record<string, unknown>
    const patch: { kind?: FileKind; subjectId?: string; schemeFileId?: number | null } = {}
    if (q.kind !== undefined) {
      if (!KINDS.includes(q.kind as FileKind)) throw new Error('Unknown file kind.')
      patch.kind = q.kind as FileKind
    }
    if (q.subjectId !== undefined) {
      if (typeof q.subjectId !== 'string' || !q.subjectId || !deps.subjectName(q.subjectId))
        throw new Error('Unknown subject.')
      patch.subjectId = q.subjectId
    }
    if (q.schemeFileId !== undefined) {
      if (
        q.schemeFileId !== null &&
        (!Number.isInteger(q.schemeFileId) ||
          q.schemeFileId === fileId ||
          !library.getFile(q.schemeFileId as number))
      )
        throw new Error('Unknown markscheme.')
      patch.schemeFileId = q.schemeFileId as number | null
    }
    return pipeline.set(fileId, patch)
  })

  handle('pipeline:approve', (p) => pipeline.approve(fileIdOf(p)))
  handle('pipeline:retry', (p) => pipeline.retry(fileIdOf(p)))
}
