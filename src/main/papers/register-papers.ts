/**
 * Papers: written and imported papers, marking, the tracker, and practice from lost marks. A real
 * question is retyped from its page the first time a paper takes it (pipeline run 2).
 */
import { join } from 'path'
import { app } from 'electron'
import type { GraphRepo } from '../db/graph-repo'
import type { LibraryRepo } from '../db/library-repo'
import type { MarksRepo } from '../db/marks-repo'
import type { PapersRepo } from '../db/papers-repo'
import type { ProfileRepo } from '../db/profile-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { ModelBackend } from '../engine/model-backend'
import { PaperMarker } from '../engine/paper-marker'
import { PaperReader } from '../engine/paper-reader'
import { PaperWriter } from '../engine/paper-writer'
import type { PersonaLibrary } from '../engine/personas'
import type { TurnRunner } from '../engine/turn-runner'
import type { DrawPage } from '../app/protocols'
import type { LessonSources } from '../library/lesson-sources'
import type { PdfText } from '../library/pdftext'
import { loadUpload } from '../lesson/uploads'
import { Retyper } from '../pipeline/retyper'
import type { UsageRecorder } from '../usage/usage-ipc'
import type { TurnUpdate } from '../../shared/ipc'
import { registerPapersHandlers } from './papers-ipc'
import type { TrackerWriter } from './tracker-writer'

export function registerPapers(deps: {
  papers: PapersRepo
  library: LibraryRepo
  subjects: SubjectsRepo
  marks: MarksRepo
  graph: GraphRepo
  repo: SessionsRepo
  profile: ProfileRepo
  personas: PersonaLibrary
  runner: TurnRunner
  sources: LessonSources
  tracker: TrackerWriter
  pdf: PdfText
  backend: ModelBackend
  drawPage: DrawPage
  uploadsDir: string
  count: UsageRecorder['count']
  emit: (u: TurnUpdate) => void
}): void {
  const { papers: papersRepo, library: libraryRepo, subjects: subjectsRepo, repo, backend } = deps
  const { emit, uploadsDir } = deps
  const retyper = new Retyper({
    papers: papersRepo,
    backend,
    filePath: (id) => libraryRepo.getFile(id)?.path ?? null,
    lines: (file, page, signal) => deps.pdf.lines(file, page, signal)
  })
  registerPapersHandlers({
    topicsFor: (subject) => subjectsRepo.topics(subjectsRepo.matchSubject(subject) ?? ''),
    recordAttempt: ({ subject, ...r }) => {
      const subjectId = subjectsRepo.matchSubject(subject)
      if (subjectId) deps.marks.recordAttempt({ ...r, subjectId })
    },
    papers: papersRepo,
    library: libraryRepo,
    drawBand: (fileId, c) => deps.drawPage(fileId, c.page, 1600, String(c.top), String(c.bottom)),
    writer: new PaperWriter({
      papers: papersRepo,
      backend,
      emit: (p) => emit({ sessionId: '', kind: 'paper', data: p }),
      retyper,
      subjects: {
        idOf: (name) => subjectsRepo.matchSubject(name),
        topics: (id) => subjectsRepo.topics(id).map(({ code, name }) => ({ code, name }))
      }
    }),
    tracker: deps.tracker,
    marker: new PaperMarker({
      papers: papersRepo,
      backend,
      emit: (a) => emit({ sessionId: '', kind: 'paper', data: a }),
      loadImage: (path) => loadUpload(uploadsDir, path),
      profile: () => deps.profile.get(),
      topicsFor: (subject) => subjectsRepo.topics(subjectsRepo.matchSubject(subject) ?? '')
    }),
    reader: new PaperReader({
      papers: papersRepo,
      backend,
      emit: (a) => emit({ sessionId: '', kind: 'paper', data: a }),
      loadImage: (path) => loadUpload(uploadsDir, path)
    }),
    startPractice: async (goal, topics) => {
      const ideas = [...new Set(topics.flatMap((t) => deps.graph.search(t, 3).map((p) => p.id)))]
      const o = repo.lessonDefaults()
      const s = repo.createSession(goal, o.model, o.effort, 'practice', ideas.slice(0, 12), {
        persona: deps.personas.practiceDefaultId()
      })
      void deps.runner.start(s.id).catch(() => undefined)
      deps.count('practice-started')
      return s.id
    },
    addFile: (path) => deps.sources.addFile(path, { pdfOnly: true }),
    defaults: () => repo.lessonDefaults(),
    dir: join(app.getPath('userData'), 'papers'),
    emit,
    count: deps.count
  })
}
