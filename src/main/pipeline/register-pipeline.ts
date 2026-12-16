/** Files he adds (packs and past papers first) are prepared once, in the background. */
import type { Db } from '../db/connection'
import { FileJobsRepo } from '../db/file-jobs-repo'
import { SectionsRepo } from '../db/sections-repo'
import type { LibraryRepo } from '../db/library-repo'
import type { PapersRepo } from '../db/papers-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { ModelBackend } from '../engine/model-backend'
import type { LibraryIndexer } from '../library/indexer'
import type { LessonSources } from '../library/lesson-sources'
import type { TrackerWriter } from '../papers/tracker-writer'
import type { TurnUpdate } from '../../shared/ipc'
import { FilePipeline } from './file-pipeline'
import { HistoryImport } from './history-import'
import { AppleLabeller, helperRun } from './apple-labeller'
import { PaidLabeller } from './labeller'
import { registerPipelineHandlers, visionOn } from './pipeline-ipc'
import { PictureReader, type PictureReaderDeps } from './picture-reader'
import type { SettingsStore } from '../language/language-start'

export function registerPipeline(deps: {
  db: Db
  /** The on-device labelling helper (resources/bin/lc-label). */
  labelBin: string
  papers: PapersRepo
  library: LibraryRepo
  sources: LessonSources
  indexer: LibraryIndexer
  subjects: SubjectsRepo
  backend: ModelBackend
  tracker: TrackerWriter
  emit: (u: TurnUpdate) => void
  /** The PDF helper, for reading picture slides again from their pictures. */
  pdf: PictureReaderDeps['pdf']
  settings: SettingsStore
  tempDir: string
}): FilePipeline {
  const {
    papers: papersRepo,
    library: libraryRepo,
    sources,
    indexer,
    subjects: subjectsRepo
  } = deps
  const fileJobs = new FileJobsRepo(deps.db)
  const sections = new SectionsRepo(deps.db)
  const pipeline = new FilePipeline({
    jobs: fileJobs,
    papers: papersRepo,
    library: libraryRepo,
    sections,
    sources: {
      addFileQueued: (path) => sources.addFileQueued(path),
      whenIndexed: (id) => indexer.whenIndexed(id),
      enqueue: (id) => indexer.enqueue(id)
    },
    subjects: {
      matchSubject: (text) => subjectsRepo.matchSubject(text),
      topics: (id) => subjectsRepo.topics(id).map(({ code, name }) => ({ code, name })),
      name: (id) => subjectsRepo.subject(id)?.name ?? null
    },
    // Apple's on-device model first; the paid model when it is off or fails (design §5).
    labeller: new AppleLabeller({
      run: helperRun(deps.labelBin),
      fallback: new PaidLabeller({ backend: deps.backend })
    }),
    // Picture slides: Mac text recognition on every page, the vision model for maths and graphs.
    pictures: new PictureReader({
      library: libraryRepo,
      pdf: deps.pdf,
      backend: deps.backend,
      visionOn: () => visionOn(deps.settings),
      tempDir: deps.tempDir
    }),
    emit: (job) => {
      deps.emit({ sessionId: '', kind: 'file-job', data: job })
      if (job.stage === 'done') deps.tracker.refresh()
    },
    now: () => new Date().toISOString()
  })
  registerPipelineHandlers({
    pipeline,
    jobs: fileJobs,
    library: libraryRepo,
    subjectName: (id) => subjectsRepo.subject(id)?.name ?? null,
    questionsIn: (id) => papersRepo.pastQuestions(id).length,
    sectionsIn: (fileId) => sections.count(fileId),
    history: new HistoryImport({
      papers: papersRepo,
      library: libraryRepo,
      now: () => new Date().toISOString()
    }),
    settings: deps.settings
  })
  // After the indexer exists: jobs cut off by a quit carry on.
  pipeline.resume()
  return pipeline
}
