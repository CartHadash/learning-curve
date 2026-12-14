/**
 * IPC for first-run setup (first-run setup design 2026-12-04, §1 to §3): whether setup shows,
 * starting or resuming its conversation, skipping it, a syllabus dropped into it, and the two web
 * pages the welcome page may open. Finishing (setup_done, or Skip) turns the profile into
 * subjects, deadlines and the rest.
 */
import { basename } from 'node:path'
import { app, ipcMain } from 'electron'
import { isPickedSource } from '../app/picked-path'
import type { Channel, Req, Res, TurnUpdate } from '../../shared/ipc'
import type { Language } from '../../shared/i18n'
import type { Session } from '../../core/types'
import type { Subject } from '../../core/subjects/types'
import { emptyProfile, mergeProfile, type ProfileSubject } from '../../core/profile/profile'
import type { ProfileRepo } from '../db/profile-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { TurnRunner } from '../engine/turn-runner'
import { tMain } from '../language/i18n'
import type { UsageRecorder } from '../usage/usage-ipc'

/** Claude's plans page, for an account on the Free plan. */
export const PLANS_URL = 'https://claude.com/pricing'

/**
 * Setup conversations he started again (Run setup again, in Settings or on the start screen),
 * whose first turn is handed the profile he already has. Filled by 'setup:rerun'.
 */
export const rerunIds = new Set<string>()

export interface SetupDeps {
  profile: Pick<ProfileRepo, 'get' | 'save' | 'needsSetup'>
  sessions: Pick<
    SessionsRepo,
    'latestSetup' | 'createSetup' | 'listMessages' | 'getTurnState' | 'getSession'
  >
  runner: Pick<TurnRunner, 'start' | 'isRunning' | 'stopAndWait' | 'retry'>
  /** Puts a file in his library and reads it now (`LessonSources.addFile`); its file id. */
  addFile: (path: string) => Promise<number>
  /** The app's language now: a new setup conversation is held in it. */
  language: () => Language
  /** Turns the profile into the app's things and queues topic drafts for new subjects. */
  apply: () => void
  /** The address the running login printed, if any. */
  signInAddress: () => string | undefined
  openExternal: (url: string) => unknown
  /**
   * Records the first run's setup steps (first-run setup design §7). Reruns record nothing, so
   * the report's setup minutes always describe the first setup.
   */
  usage?: Pick<UsageRecorder, 'event' | 'has'>
  /**
   * His subject rows as they are now (removed ones left out). A rerun whose profile names no
   * subject (an install from before setup) starts from these, so Claude knows them and a
   * correction reaches the same row instead of making a copy.
   */
  liveSubjects?: () => ReadonlyArray<Pick<Subject, 'id' | 'name' | 'level'>>
}

/** How the window asks for the conversation (see `begin`). */
export interface BeginRequest {
  /** The conversation the window just left for the welcome page: it comes back as it was. */
  sessionId?: string
  /** He pressed Continue: a turn that failed (or a first turn that never ran) runs again. */
  retry?: boolean
}

export interface SetupService {
  status(): Res<'setup:status'>
  begin(req?: BeginRequest): Promise<Session>
  /** Run setup again: a new conversation (the old ones are kept) that starts from his profile. */
  rerun(): Promise<Session>
  skip(): Promise<void>
  addFile(path: string): Promise<{ fileId: number; name: string }>
  open(which: 'sign-in' | 'plans'): void
  /** Watches the runner's updates for a setup conversation that finished. */
  onUpdate(u: TurnUpdate): void
}

export function setupService(deps: SetupDeps): SetupService {
  const { profile, sessions, runner } = deps
  const fail = (e: unknown): void =>
    console.error('[setup] turn', e instanceof Error ? e.message : e)
  /** The newest setup conversation, while the profile is not finished. */
  const unfinished = (): Session | null => {
    const origin = profile.get()?.origin
    if (origin !== undefined && origin !== 'in-progress') return null
    return sessions.latestSetup()
  }

  /**
   * Before a rerun's first turn: a profile with no subjects (his install from before setup) takes
   * his live subject rows, ids included, so Claude is handed them and applying the profile maps
   * each to its own row. The origin is kept ('existing' stays 'existing').
   */
  const fillSubjects = (): void => {
    const stored = profile.get()
    if (!stored || stored.profile.subjects.length || !deps.liveSubjects) return
    const rows = deps.liveSubjects()
    if (!rows.length) return
    const subjects: ProfileSubject[] = rows.map((r) => ({
      name: r.name,
      // A learning track's 'track' is a kind of row, not a level he named.
      level: r.level && r.level !== 'track' ? r.level : null,
      subjectId: r.id,
      examDate: null,
      goal: null,
      topic: null,
      deadlineId: null
    }))
    profile.save({ ...stored.profile, subjects }, stored.origin)
  }

  return {
    status() {
      const show = profile.needsSetup()
      // The window asks once per launch; the welcome page counts the first time it is shown.
      if (show && deps.usage && !deps.usage.has('welcome-shown')) deps.usage.event('welcome-shown')
      return { show, sessionId: show ? (unfinished()?.id ?? null) : null }
    },

    async begin(req = {}) {
      // The conversation he left for the welcome page comes back as it was, even after setup
      // finished (a correction that failed); otherwise the unfinished one, or a new one.
      const back = req.sessionId ? sessions.getSession(req.sessionId) : null
      const existing = back?.kind === 'setup' ? back : unfinished()
      const s = existing ?? sessions.createSetup({ model: 'sonnet', language: deps.language() })
      if (!existing) deps.usage?.event('conversation-started')
      // Claude is called only when he asked: a new conversation (he pressed Continue) gets its
      // first turn, and Continue also runs again a first turn that never ran or a turn that
      // failed. Opening the app on an unfinished setup calls nothing: its Retry is there.
      if (!runner.isRunning(s.id) && (!existing || req.retry)) {
        if (!sessions.listMessages(s.id).length) void runner.start(s.id).catch(fail)
        else if (sessions.getTurnState(s.id).status === 'error') void runner.retry(s.id).catch(fail)
      }
      return s
    },

    async rerun() {
      // He clicked Run setup again, so its first turn may start; coming back to it later (begin
      // with its id) starts nothing by itself. Setup doesn't take over the app at the next launch:
      // his profile keeps its origin until the conversation finishes.
      fillSubjects()
      const s = sessions.createSetup({ model: 'sonnet', language: deps.language() })
      rerunIds.add(s.id)
      void runner.start(s.id).catch(fail)
      return s
    },

    async skip() {
      // A turn still running is stopped first, with anything he queued behind it dropped, and
      // only once it has finished undoing itself is the skip saved: nothing lands after it.
      const latest = sessions.latestSetup()
      if (latest)
        await runner.stopAndWait(latest.id).catch((e: unknown) => {
          console.error('[setup] stop before skip', e instanceof Error ? e.message : e)
        })
      // Skipping a rerun keeps the profile he already had (and its origin): only a setup never
      // finished becomes skipped.
      const stored = profile.get()
      if (!stored || stored.origin === 'in-progress') {
        profile.save(stored?.profile ?? emptyProfile(), 'skipped')
        deps.usage?.event('setup-skipped')
      }
      deps.apply()
    },

    async addFile(path) {
      const fileId = await deps.addFile(path)
      // Setup's own list (not a lesson's files); a subject Claude already gave it is kept.
      const stored = profile.get()
      const p = stored?.profile ?? emptyProfile()
      if (!p.files.some((f) => f.fileId === fileId))
        profile.save(
          mergeProfile(p, { files: [{ fileId, subject: null }] }),
          stored?.origin ?? 'in-progress'
        )
      return { fileId, name: basename(path) }
    },

    open(which) {
      const url =
        which === 'plans' ? PLANS_URL : which === 'sign-in' ? deps.signInAddress() : undefined
      // Only a web address the app itself knows: never a file, a script or anything typed.
      if (url?.startsWith('https://'))
        void Promise.resolve(deps.openExternal(url)).catch(() => undefined)
    },

    onUpdate(u) {
      if (u.kind !== 'setup-done') return
      // Only the first finish of the first setup: a later correction (saved after the card, with or
      // without another setup_done) or a rerun keeps its minutes.
      const correction = (u.data as { correction?: boolean } | null)?.correction === true
      if (deps.usage && !correction && !rerunIds.has(u.sessionId) && !deps.usage.has('setup-done'))
        deps.usage.event('setup-done')
      deps.apply()
    }
  }
}

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerSetupHandlers(deps: SetupDeps): SetupService {
  const svc = setupService(deps)
  handle('setup:status', () => svc.status())
  handle('setup:begin', (p) =>
    svc.begin({
      sessionId: typeof p?.sessionId === 'string' ? p.sessionId : undefined,
      retry: p?.retry === true
    })
  )
  handle('setup:rerun', () => svc.rerun())
  handle('setup:skip', () => svc.skip())
  handle('setup:add-file', (p) => {
    // Only an existing source file outside hidden folders and the app's own data (picked-path.ts).
    if (!isPickedSource(p?.path, [app.getPath('userData')]))
      throw new Error(tMain('main.data.library.not_a_source'))
    return svc.addFile(p.path)
  })
  handle('setup:open', (p) => svc.open(p?.which))
  return svc
}
