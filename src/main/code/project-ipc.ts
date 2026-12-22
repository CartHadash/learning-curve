/**
 * The project panel's channels (12-16 design, "The project panel"): a code project's files and
 * tests, his edits, and Run / Run tests on the whole project. Only his presses reach these.
 */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import { isProjectLanguage, type ProjectFile } from '../../core/project/project'
import { MAX_IO_TESTS, type IoTest } from '../../core/project/io-test'
import { checkProjectPath, FILE_LIMIT, type Owner, type ProjectRepo } from '../db/project-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { CodeRunner } from './code-runner'
import { tMain } from '../language/i18n'
import { displayTitle } from '../../core/lesson/lesson-name'
import { folderIsEmpty, writeProjectFolder } from './project-folder'
import type { FeatureName } from '../../core/usage/events'

export interface ProjectDeps {
  projects: ProjectRepo
  sessions: Pick<SessionsRepo, 'getSession'>
  runner: Pick<CodeRunner, 'runProject'>
  /** The hidden io tests of what he is answering now: a lesson's check, or a practice problem. */
  hiddenTests?: (sessionId: string) => IoTest[]
  count?: (feature: FeatureName) => void
  /** The folder picker for Save as folder (main opens it, so the window never names a path). */
  pickFolder?: () => Promise<string | null>
}

/** Whose files a session works on: a project lesson's own, or a practice's copy. */
export function ownerOf(sessions: ProjectDeps['sessions'], sessionId: unknown): Owner {
  const s = typeof sessionId === 'string' ? sessions.getSession(sessionId) : null
  if (s?.kind === 'lesson' && s.isProject) return { kind: 'lesson', id: s.id }
  if (s?.kind === 'practice') return { kind: 'practice', id: s.id }
  throw new Error(tMain('main.data.project.not_a_project'))
}

const text = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error(tMain('main.data.code.too_long'))
  return v
}

/** His test, checked: a name, the input, and what it should print. */
function cleanTest(t: unknown): IoTest {
  const o = (t ?? {}) as Record<string, unknown>
  const name = text(o.name, 80).trim()
  if (!name) throw new Error(tMain('main.data.project.test_needs_name'))
  return {
    name,
    input: text(o.input ?? '', 2000),
    expected: text(o.expected ?? '', 4000),
    match: o.match === 'contains' ? 'contains' : 'exact'
  }
}

export interface ProjectHandlers {
  files(p: Req<'project:files'>): Res<'project:files'>
  saveFile(p: Req<'project:save-file'>): ProjectFile
  addTest(p: Req<'project:add-test'>): Res<'project:add-test'>
  run(p: Req<'project:run'>): Promise<Res<'project:run'>>
  stop(p: Req<'project:stop'>): void
  saveFolder(p: Req<'project:save-folder'>): Promise<Res<'project:save-folder'>>
}

/** The handlers, without Electron (tested directly); `register` puts them on ipcMain. */
export function projectHandlers(deps: ProjectDeps): ProjectHandlers {
  const running = new Map<string, AbortController>()
  /** The folder he picked that already holds something, waiting for his yes (per lesson). */
  const asked = new Map<string, string>()
  return {
    files(p: Req<'project:files'>): Res<'project:files'> {
      const owner = ownerOf(deps.sessions, p?.sessionId)
      // A tutor's test is hidden: the window gets its name only, never its input or output.
      const tests = deps.projects
        .tests(owner)
        .map((t) => (t.source === 'student' ? t : { ...t, input: '', expected: '' }))
      return { files: deps.projects.files(owner), tests }
    },

    saveFile(p: Req<'project:save-file'>): ProjectFile {
      const owner = ownerOf(deps.sessions, p?.sessionId)
      const path = checkProjectPath(text(p.path, 200))
      const content = text(p.content, FILE_LIMIT)
      const now = deps.projects.file(owner, path)
      // Opening a given file and changing nothing keeps it given.
      if (now && now.content === content) return now
      return deps.projects.editFile(owner, path, content)
    },

    addTest(p: Req<'project:add-test'>): Res<'project:add-test'> {
      const owner = ownerOf(deps.sessions, p?.sessionId)
      if (deps.projects.tests(owner).length >= 3 * MAX_IO_TESTS)
        throw new Error(tMain('main.data.project.too_many_tests'))
      return deps.projects.addTest(owner, { ...cleanTest(p.test), source: 'student' })
    },

    async run(p: Req<'project:run'>): Promise<Res<'project:run'>> {
      const owner = ownerOf(deps.sessions, p?.sessionId)
      if (!isProjectLanguage(p.language as string))
        throw new Error(tMain('main.data.code.not_runnable'))
      const files = deps.projects.files(owner).map((f) => ({ path: f.path, content: f.content }))
      if (p.open) {
        const path = checkProjectPath(text(p.open.path, 200))
        const content = text(p.open.content, FILE_LIMIT)
        const i = files.findIndex((f) => f.path === path)
        if (i === -1) files.push({ path, content })
        else files[i] = { path, content }
      }
      // The project's tests (his own, and any a tutor kept), then those of what he is answering now.
      const kept = deps.projects.tests(owner)
      const tests = p.tests
        ? [
            ...kept.map(({ name, input, expected, match }) => ({ name, input, expected, match })),
            ...(deps.hiddenTests?.(p.sessionId) ?? [])
          ]
        : undefined
      const hidden = (i: number): boolean => i >= kept.length || kept[i].source !== 'student'
      running.get(p.sessionId)?.abort()
      const abort = new AbortController()
      running.set(p.sessionId, abort)
      deps.count?.('code-check')
      try {
        const r = await deps.runner.runProject({
          language: p.language,
          files,
          ...(tests ? { tests } : p.input ? { stdin: text(p.input, FILE_LIMIT) } : {}),
          signal: abort.signal
        })
        return {
          output: r.output,
          ok: r.ok,
          timedOut: r.timedOut,
          ms: r.ms,
          ...(r.missing ? { missing: true } : {}),
          // Hidden tests stay hidden (his rule): their name and whether they passed, nothing of
          // what they expected or got. His own keep the whole message. A result list that does
          // not line up with the tests is shown with no messages at all.
          ...(r.tests
            ? {
                tests: r.tests.map((t, i) =>
                  hidden(i) || r.tests!.length !== tests?.length ? { name: t.name, ok: t.ok } : t
                )
              }
            : {})
        }
      } finally {
        if (running.get(p.sessionId) === abort) running.delete(p.sessionId)
      }
    },

    stop(p: Req<'project:stop'>): void {
      if (typeof p?.sessionId === 'string') running.get(p.sessionId)?.abort()
    },

    async saveFolder(p: Req<'project:save-folder'>): Promise<Res<'project:save-folder'>> {
      const owner = ownerOf(deps.sessions, p?.sessionId)
      const s = deps.sessions.getSession(p.sessionId)!
      const language = s.codeLanguage
      if (!isProjectLanguage(language)) throw new Error(tMain('main.data.project.not_a_project'))
      // His yes to a folder that holds something: only the one he picked just before.
      let folder = p.again ? (asked.get(p.sessionId) ?? null) : null
      if (!p.again) {
        folder = (await deps.pickFolder?.()) ?? null
        if (!folder) return { status: 'cancelled' }
        if (!folderIsEmpty(folder)) {
          asked.set(p.sessionId, folder)
          return { status: 'not-empty', folder }
        }
      }
      if (!folder) return { status: 'cancelled' }
      asked.delete(p.sessionId)
      const files = deps.projects.files(owner).map((f) => ({ path: f.path, content: f.content }))
      try {
        writeProjectFolder(folder, files, language!, displayTitle(s))
      } catch (e) {
        console.error('[project] save as folder', e instanceof Error ? e.message : e)
        const full = (e as { code?: unknown }).code === 'ENOSPC'
        throw new Error(
          tMain(`main.data.project.${full ? 'save_no_room' : 'cant_save'}`, { folder }),
          { cause: e }
        )
      }
      return { status: 'saved', folder }
    }
  }
}

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerProjectHandlers(deps: ProjectDeps): void {
  const h = projectHandlers(deps)
  handle('project:files', (p) => h.files(p))
  handle('project:save-file', (p) => h.saveFile(p))
  handle('project:add-test', (p) => h.addTest(p))
  handle('project:run', (p) => h.run(p))
  handle('project:stop', (p) => h.stop(p))
  handle('project:save-folder', (p) => h.saveFolder(p))
}
