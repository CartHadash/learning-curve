/**
 * The file pipeline's requests: add files, list their jobs, and his choices on each row.
 */
import { app, dialog, ipcMain } from 'electron'
import { access, readFile, stat } from 'node:fs/promises'
import { HistoryCsvError } from '../../core/pipeline/history-csv'
import { tMain } from '../language/i18n'
import { isPickedSource } from '../app/picked-path'
import { SOURCE_EXTENSIONS } from '../../core/library/text-files'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { FileJobsRepo } from '../db/file-jobs-repo'
import type { LibraryRepo } from '../db/library-repo'
import type { FileKind } from '../../core/pipeline/types'
import type { FilePipeline } from './file-pipeline'
import type { HistoryImport } from './history-import'
import type { SettingsStore } from '../language/language-start'

/** Settings key: '0' when he turned the vision model for slides off. */
export const VISION_KEY = 'pictures_vision'

/** Whether hard slide pages may go to the vision model: on unless he turned it off. */
export function visionOn(settings: Pick<SettingsStore, 'get'>): boolean {
  return settings.get(VISION_KEY) !== '0'
}

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const KINDS: readonly FileKind[] = ['paper', 'bank', 'scheme', 'other']
/** Most files one add takes. */
const MAX_PATHS = 100
/** Largest question history file read (a few thousand rows are well under this). */
const MAX_HISTORY_BYTES = 5_000_000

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
  /** How many sections a file that is not questions was split into. */
  sectionsIn: (fileId: number) => number
  history: Pick<HistoryImport, 'run'>
  settings: SettingsStore
}): void {
  const { pipeline, jobs, library } = deps

  handle('pipeline:add', (p) => {
    const paths = isObject(p) && Array.isArray(p.paths) ? p.paths : []
    if (!paths.length || paths.length > MAX_PATHS || paths.some((x) => typeof x !== 'string'))
      throw new Error(`Choose between 1 and ${MAX_PATHS} files.`)
    // Only existing source files outside hidden folders and the app's own data, checked where
    // links really point (picked-path.ts), as every channel that takes a path does.
    if ((paths as string[]).some((x) => !isPickedSource(x, [app.getPath('userData')])))
      throw new Error('Only PDFs, slides, photos and code or text files can be added.')
    return pipeline.add(paths as string[])
  })

  handle('pipeline:pick', async () => {
    const r = await dialog.showOpenDialog({
      title: tMain('main.app.papers.pick_title'),
      buttonLabel: tMain('main.app.papers.pick_button'),
      filters: [
        {
          name: tMain('main.app.papers.pick_filter'),
          extensions: SOURCE_EXTENSIONS.map((e) => e.slice(1))
        }
      ],
      properties: ['openFile', 'multiSelections']
    })
    return r.canceled ? [] : r.filePaths
  })

  handle('pipeline:list', async () => {
    const files = new Map(library.listFiles().map((f) => [f.id, f]))
    // The app keeps no copy of an added file, only its text: if the original has been deleted
    // or moved, the row says so instead of staying "ready".
    const there = new Map(
      await Promise.all(
        [...files.values()].map(
          async (f) =>
            [
              f.id,
              await access(f.path).then(
                () => true,
                () => false
              )
            ] as const
        )
      )
    )
    return jobs.list().map((j) => ({
      ...j,
      addedAt: files.get(j.fileId)?.indexedAt ?? j.updatedAt,
      missing: files.has(j.fileId) && there.get(j.fileId) === false,
      name: files.get(j.fileId)?.name ?? '',
      pages: files.get(j.fileId)?.pages ?? null,
      subjectName: j.subjectId ? deps.subjectName(j.subjectId) : null,
      questions: j.pastPaperId === null ? 0 : deps.questionsIn(j.pastPaperId),
      sections: j.kind === 'other' ? deps.sectionsIn(j.fileId) : 0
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

  handle('pipeline:vision', () => visionOn(deps.settings))
  handle('pipeline:set-vision', (p) => {
    if (!isObject(p) || typeof p.on !== 'boolean') throw new Error('On or off is needed.')
    deps.settings.set(VISION_KEY, p.on ? null : '0')
    return visionOn(deps.settings)
  })

  handle('pipeline:approve', (p) => pipeline.approve(fileIdOf(p)))
  handle('pipeline:retry', (p) => pipeline.retry(fileIdOf(p)))
  // Takes a file out of the library, never off his Mac. One still being read is left alone.
  handle('pipeline:remove', (p) => {
    const fileId = fileIdOf(p)
    const job = jobs.get(fileId)
    if (job && !['done', 'failed', 'waiting'].includes(job.stage))
      throw new Error('This file is still being read. Try again in a moment.')
    library.removeDocument(fileId)
  })

  // The main process opens the picker itself, so the window can never name a file to read.
  handle('pipeline:import-history', async () => {
    const r = await dialog.showOpenDialog({
      title: tMain('main.app.papers.history_title'),
      buttonLabel: tMain('main.app.papers.history_button'),
      filters: [{ name: 'CSV', extensions: ['csv'] }],
      properties: ['openFile']
    })
    const path = r.canceled ? undefined : r.filePaths[0]
    if (!path) return null
    if ((await stat(path)).size > MAX_HISTORY_BYTES)
      throw new Error(tMain('main.app.papers.history_too_big'))
    try {
      return deps.history.run(await readFile(path, 'utf8'))
    } catch (e) {
      if (e instanceof HistoryCsvError)
        throw new Error(
          tMain('main.app.papers.history_columns', { columns: e.missing.join(', ') }),
          { cause: e }
        )
      throw e
    }
  })
}
