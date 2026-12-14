/** Files he adds (packs and past papers first) are prepared once, in the background. */
import type { Db } from '../db/connection'
import { FileJobsRepo } from '../db/file-jobs-repo'
import type { LibraryRepo } from '../db/library-repo'
import type { PapersRepo } from '../db/papers-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { ModelBackend } from '../engine/model-backend'
import type { LibraryIndexer } from '../library/indexer'
import type { LessonSources } from '../library/lesson-sources'
import type { TrackerWriter } from '../papers/tracker-writer'
import type { TurnUpdate } from '../../shared/ipc'
import { FilePipeline } from './file-pipeline'
import { PaidLabeller } from './labeller'
import { registerPipelineHandlers } from './pipeline-ipc'

export function registerPipeline(deps: {
  db: Db
  papers: PapersRepo
  library: LibraryRepo
  sources: LessonSources
  indexer: LibraryIndexer
  subjects: SubjectsRepo
  backend: ModelBackend
  tracker: TrackerWriter
  emit: (u: TurnUpdate) => void
}): void {
  const {
    papers: papersRepo,
    library: libraryRepo,
    sources,
    indexer,
    subjects: subjectsRepo
  } = deps
  const fileJobs = new FileJobsRepo(deps.db)
  const pipeline = new FilePipeline({
    jobs: fileJobs,
    papers: papersRepo,
    library: libraryRepo,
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
    labeller: new PaidLabeller({ backend: deps.backend }),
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
    questionsIn: (id) => papersRepo.pastQuestions(id).length
  })
  // After the indexer exists: jobs cut off by a quit carry on.
  pipeline.resume()
}
