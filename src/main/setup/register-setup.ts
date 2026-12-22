/**
 * Sign-in, the first-run setup conversation, and turning his profile into subjects and deadlines
 * (first-run setup design 2026-12-04). Topic lists for new subjects no catalogue template covers
 * are drafted in the background.
 */
import { app, shell } from 'electron'
import type { Db } from '../db/connection'
import { DeadlinesRepo } from '../db/deadlines-repo'
import type { ProfileRepo } from '../db/profile-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { ModelBackend } from '../engine/model-backend'
import type { PersonaLibrary } from '../engine/personas'
import type { TurnRunner } from '../engine/turn-runner'
import type { LibraryReader } from '../library/library-reader'
import type { LessonSources } from '../library/lesson-sources'
import type { SettingsStore } from '../language/language-start'
import type { UsageRecorder } from '../usage/usage-ipc'
import type { Language } from '../../shared/i18n'
import type { TurnUpdate } from '../../shared/ipc'
import { CATALOG } from '../../core/subjects/catalog'
import { registerSubjectListHandlers } from '../subjects/subjects-ipc'
import { applyProfile } from './apply-profile'
import { registerSetupHandlers, type SetupService } from './setup-ipc'
import { registerSignInHandlers } from './sign-in-ipc'
import { SubjectDrafter, type DraftJob } from './subject-drafter'

/** Unfinished topic lists wait this long after launch, so opening the app stays quick. */
const RETRY_AFTER = 20_000

export function registerSetup(deps: {
  db: Db
  repo: SessionsRepo
  profile: ProfileRepo
  subjects: SubjectsRepo
  personas: PersonaLibrary
  settings: SettingsStore
  backend: ModelBackend
  libraryReader: LibraryReader
  sources: LessonSources
  runner: TurnRunner
  language: () => Language
  usage: UsageRecorder
  claudeConfigDir: string | null
  emit: (u: TurnUpdate) => void
}): SetupService {
  const { profile: profileRepo, subjects: subjectsRepo, emit } = deps
  const signIn = registerSignInHandlers(deps.usage, deps.claudeConfigDir)
  // A login still waiting for the browser stops with the app, never left running.
  app.on('before-quit', () => signIn.cancel())
  const drafter = new SubjectDrafter({
    backend: deps.backend,
    library: deps.libraryReader,
    subjects: subjectsRepo,
    programme: () => {
      const p = profileRepo.get()?.profile
      return { programme: p?.programme ?? null, stage: p?.stage ?? null }
    },
    onDrafted: () => emit({ sessionId: '', kind: 'today', data: null })
  })
  /** A draft for one subject, from the syllabus he gave for it when there is one. */
  const draftJob = (s: { id: string; name: string }): DraftJob => ({
    subjectId: s.id,
    fileId:
      profileRepo
        .get()
        ?.profile.files.find((f) => f.subject?.trim().toLowerCase() === s.name.trim().toLowerCase())
        ?.fileId ?? null
  })
  // A list that never came (the AI failed, or the app closed half-way) is tried once per launch.
  const retry = setTimeout(() => drafter.queue(subjectsRepo.undrafted().map(draftJob)), RETRY_AFTER)
  app.on('before-quit', () => clearTimeout(retry))
  const deadlinesRepo = new DeadlinesRepo(deps.db)
  const applyProfileNow = (): void => {
    try {
      const { drafts } = applyProfile({
        profiles: profileRepo,
        subjects: subjectsRepo,
        deadlines: deadlinesRepo,
        personas: deps.personas,
        settings: deps.settings,
        catalog: CATALOG
      })
      drafter.queue(drafts)
    } catch (e) {
      console.error('[setup] apply', e instanceof Error ? e.message : e)
    }
    // His subjects and deadlines changed: screens showing them load again.
    emit({ sessionId: '', kind: 'today', data: null })
  }
  registerSubjectListHandlers({
    profiles: profileRepo,
    subjects: subjectsRepo,
    apply: applyProfileNow,
    draft: (subjectId) => {
      drafter.queue([{ subjectId, fileId: null }])
      emit({ sessionId: '', kind: 'today', data: null })
    },
    redraft: (subjectId) => {
      const s = subjectsRepo.undrafted().find((x) => x.id === subjectId)
      return s ? drafter.request(draftJob(s)) : Promise.resolve('drafted')
    }
  })
  return registerSetupHandlers({
    profile: profileRepo,
    sessions: deps.repo,
    runner: deps.runner,
    language: deps.language,
    apply: applyProfileNow,
    addFile: (path) => deps.sources.addFile(path),
    signInAddress: () => signIn.address(),
    openExternal: (url) => shell.openExternal(url),
    usage: deps.usage,
    liveSubjects: () => subjectsRepo.subjects()
  })
}
