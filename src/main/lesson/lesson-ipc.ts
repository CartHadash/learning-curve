import type { ReviewsRepo } from '../db/reviews-repo'
import { readFile, stat } from 'node:fs/promises'
import { parseLessonOptions } from '../../core/lesson/lesson-options'
import {
  builtInRole,
  isPracticeStyle,
  isProjectRole,
  joinStyle,
  lessonStyle
} from '../../core/personas/persona'
import { app, dialog, ipcMain, shell } from 'electron'
import type { SessionsRepo } from '../db/sessions-repo'
import type { GraphRepo } from '../db/graph-repo'
import type { PracticeRepo } from '../db/practice-repo'
import { toView } from '../../core/practice/arc'
import type { GraphExtractor } from '../engine/graph-extractor'
import type { GraphTidier } from '../engine/graph-tidier'
import type { TurnRunner } from '../engine/turn-runner'
import type { SideRunner } from '../engine/side-runner'
import type { LibraryService } from '../library/library-service'
import type { LessonSources } from '../library/lesson-sources'
import type { LibraryRepo } from '../db/library-repo'
import { claudeStatus } from '../ai/claude-status'
import { saveUpload } from './uploads'
import { signInMessage } from '../../core/setup/sign-in'
import { lessonsOf } from '../subjects/subjects-ipc'
import { sessionColours } from '../../core/subjects/session-colours'
import type { SubjectsRepo } from '../db/subjects-repo'
import {
  MAX_GOAL_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_QUOTE_LENGTH,
  type Channel,
  type Req,
  type Res
} from '../../shared/ipc'
import { liveTargets } from '../../core/practice/targets'
import { SOURCE_EXTENSIONS } from '../../core/library/text-files'
import { openLibraryFile } from '../library/open-file'
import { cleanAnswer, MAX_PHOTOS_PER_ANSWER } from '../../core/engine/clean-answer'
import { isLessonSize } from '../../core/lesson/lesson-size'
import { tMain } from '../language/i18n'
import { isPickedSource } from '../app/picked-path'
import { practiceIdeasGoal } from '../../core/lesson/goals'
import type { FeatureName } from '../../core/usage/events'
import { registerGraphHandlers } from '../graph/graph-ipc'
import { practiceProject, projectView } from '../../core/project/project'
import { guessLanguage } from '../../core/code/languages'
import type { ProjectRepo } from '../db/project-repo'

/** Registers a typed handler for one channel. Errors reach the window as rejected promises. */
function handle<C extends Channel>(
  channel: C,
  fn: (payload: Req<C>) => Res<C> | Promise<Res<C>>
): void {
  ipcMain.handle(channel, (_event, payload: Req<C>) => fn(payload))
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 100

export function registerIpcHandlers(
  repo: SessionsRepo,
  runner: TurnRunner,
  side: SideRunner,
  library: LibraryService,
  sources: LessonSources,
  libraryRepo: LibraryRepo,
  uploadsDir: string,
  graph?: {
    repo: GraphRepo
    extractor: GraphExtractor
    tidier?: GraphTidier
    /** When he last opened the graph (ISO), for the ideas new since. */
    seenAt?: () => string | null
  },
  practiceRepo?: PracticeRepo,
  subjects?: SubjectsRepo,
  reviews?: ReviewsRepo,
  /**
   * His default style, which a new lesson, practice or project starts in unless he picked another
   * (absent mode: a lesson).
   */
  defaultPersona?: (mode?: 'lesson' | 'practice' | 'project') => string,
  /** Counts a feature for the usage report (never throws). */
  count: (feature: FeatureName) => void = () => undefined,
  /** The Trial's own Claude login folder (null: his usual login). */
  claudeConfigDir: string | null = null,
  /** Whether a file is one of his inbox's own, which may be attached from the app's data folder. */
  inboxFile: (path: string) => boolean = () => false,
  /** Code projects' files: practice on a topic with a finished project works on a copy. */
  projects?: ProjectRepo,
  /** Remembers a project's role for the next project (project roles design 2026-12-21). */
  rememberProjectRole: (id: string) => void = () => undefined
): void {
  handle('uploads:save', (p) => {
    if (!isObject(p) || typeof p.name !== 'string' || !(p.bytes instanceof Uint8Array))
      throw new Error(tMain('main.app.ipc.missing_photo'))
    return saveUpload(p.name, p.bytes, { dir: uploadsDir })
  })
  const paths = (v: unknown): string[] => {
    if (!Array.isArray(v) || v.length > 20 || !v.every((x) => typeof x === 'string'))
      throw new Error(tMain('main.app.ipc.up_to_20_files'))
    // Only existing source files outside hidden folders and the app's own data (picked-path.ts).
    if (v.some((x) => !isPickedSource(x, [app.getPath('userData')], inboxFile)))
      throw new Error(tMain('main.app.ipc.only_sources'))
    return v
  }
  handle('files:pick-pdfs', async () => {
    const folders = libraryRepo.getFolders()
    const r = await dialog.showOpenDialog({
      title: tMain('main.app.ipc.attach_title'),
      buttonLabel: tMain('main.app.ipc.attach_button'),
      defaultPath: folders[0],
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['openFile', 'multiSelections']
    })
    return r.canceled ? [] : r.filePaths
  })
  handle('files:pick-sources', async () => {
    const folders = libraryRepo.getFolders()
    const r = await dialog.showOpenDialog({
      title: tMain('main.app.ipc.attach_title'),
      buttonLabel: tMain('main.app.ipc.attach_button'),
      defaultPath: folders[0],
      filters: [
        {
          name: tMain('main.app.ipc.sources_filter'),
          extensions: SOURCE_EXTENSIONS.map((e) => e.slice(1))
        }
      ],
      properties: ['openFile', 'multiSelections']
    })
    return r.canceled ? [] : r.filePaths
  })
  handle('files:pick-photos', async () => {
    const r = await dialog.showOpenDialog({
      title: tMain('main.app.ipc.photos_title'),
      buttonLabel: tMain('main.app.ipc.attach_button'),
      defaultPath: app.getPath('pictures'),
      filters: [
        {
          name: tMain('main.app.ipc.photos_filter'),
          extensions: ['png', 'jpg', 'jpeg', 'heic', 'heif', 'webp']
        }
      ],
      properties: ['openFile', 'multiSelections']
    })
    if (r.canceled) return []
    // Saved like a pasted photo (HEIC becomes JPEG); at most four answer one question.
    const saved: string[] = []
    for (const file of r.filePaths.slice(0, 4))
      saved.push((await saveUpload(file, await readFile(file), { dir: uploadsDir })).path)
    return saved
  })
  handle('settings:lesson-size', () => repo.lessonSize())
  handle('settings:set-lesson-size', (p) => {
    if (!isObject(p) || !isLessonSize(p.size))
      throw new Error(tMain('main.app.ipc.choose_text_size'))
    return repo.setLessonSize(p.size)
  })
  handle('lesson-sources:add', async (p) => {
    if (!isObject(p) || !isId(p.sessionId)) throw new Error(tMain('main.app.ipc.missing_lesson'))
    const files = paths(p.paths)
    const added = await sources.attach(p.sessionId, files)
    for (let i = 0; i < files.length; i++) count('file-attached')
    return added
  })
  handle('lesson-sources:remove', (p) => {
    if (!isObject(p) || !isId(p.sessionId) || typeof p.fileId !== 'number')
      throw new Error(tMain('main.app.ipc.missing_file'))
    return sources.remove(p.sessionId, p.fileId)
  })
  handle('library:open-file', async (p) => {
    if (!isObject(p) || typeof p.fileId !== 'number')
      throw new Error(tMain('main.app.ipc.missing_file'))
    // Only files in his library index, never an arbitrary path from the window.
    const file = libraryRepo.getFile(p.fileId)
    if (!file) throw new Error(tMain('main.app.ipc.file_not_in_library'))
    await openLibraryFile(file.path, shell)
  })
  handle('library:get', () => library.view())
  handle('library:add-folder', async () => {
    const r = await dialog.showOpenDialog({
      title: tMain('main.app.ipc.add_folder_title'),
      buttonLabel: tMain('main.app.ipc.add_folder_button'),
      properties: ['openDirectory']
    })
    if (r.canceled || !r.filePaths[0]) return library.view()
    return library.addFolder(r.filePaths[0])
  })
  handle('library:read-now', () => library.readNow())
  handle('library:stop-reading', () => library.stopReading())
  handle('library:remove-folder', (p) => {
    if (!isObject(p) || typeof p.folder !== 'string')
      throw new Error(tMain('main.app.ipc.missing_folder'))
    return library.removeFolder(p.folder)
  })
  handle('sessions:list', () => repo.listSessions())
  handle('sessions:archive', (p) => {
    if (!isObject(p) || !isId(p.id) || typeof p.archived !== 'boolean')
      throw new Error(tMain('main.app.ipc.missing_chat'))
    return repo.setArchived(p.id, p.archived)
  })
  handle('sessions:delete', async (p) => {
    if (!isObject(p) || !isId(p.id)) throw new Error(tMain('main.app.ipc.missing_chat'))
    await runner.stopAndWait(p.id)
    repo.deleteSession(p.id)
  })
  handle('sessions:colours', () => {
    const confirmed = subjects?.confirmedSubjects() ?? new Map<string, string>()
    return sessionColours(
      repo.listSessions().map((s) => s.id),
      (id) => confirmed.get(id) ?? null
    )
  })

  handle('sessions:create', async (p) => {
    if (!isObject(p) || typeof p.goal !== 'string')
      throw new Error(tMain('main.app.ipc.lesson_needs_goal'))
    const practice = p.kind === 'practice'
    const targets = practice ? practiceTargets(p.targets) : []
    let goal = p.goal.trim()
    // Practice can start from ideas alone; its title then says how many.
    if (!goal && practice && targets.length) goal = practiceIdeasGoal(targets.length, tMain)
    if (!goal)
      throw new Error(
        practice
          ? tMain('main.app.ipc.write_what_to_practise')
          : tMain('main.app.ipc.write_what_to_understand')
      )
    if (goal.length > MAX_GOAL_LENGTH)
      throw new Error(tMain('main.app.ipc.goal_too_long', { max: MAX_GOAL_LENGTH }))
    const files = p.sources === undefined ? [] : paths(p.sources)
    // Check the files exist before the lesson is made, so a bad file doesn't leave a half lesson.
    for (const f of files)
      await stat(f).catch(() => {
        throw new Error(tMain('main.app.ipc.couldnt_open_file', { name: f.split('/').pop() }))
      })
    // His choice becomes the default the start screen offers next time.
    const options = parseLessonOptions(p, repo.lessonDefaults())
    // The persona is not remembered here: the start screen always offers his default persona.
    const { persona, ...remembered } = options
    const project = !practice && p.project === true
    repo.setLessonDefaults({
      ...remembered,
      mode: practice ? 'practice' : project ? 'project' : 'teach'
    })
    // Each mode starts only in a style of its own: a lesson in a voice and shape, practice in a
    // marking and pace, a project in a role (his own file alone counts as a role).
    const kind = practice ? 'practice' : project ? 'project' : 'lesson'
    const fits =
      !!persona &&
      (kind === 'practice'
        ? isPracticeStyle(persona)
        : kind === 'project'
          ? isProjectRole(persona)
          : !isPracticeStyle(persona) && !builtInRole(persona))
    const style = fits ? persona : defaultPersona?.(kind)
    const session = repo.createSession(
      goal,
      options.model,
      options.effort,
      practice ? 'practice' : 'lesson',
      targets,
      {
        ownStart: !practice && p.ownStart === true,
        // Project mode in the start box: a lesson he finishes by making something (v0.3.0).
        isProject: project,
        persona: style
      }
    )
    if (project && style) rememberProjectRole(style)
    count(practice ? 'practice-started' : 'lesson-started')
    if (files.length) {
      await sources.attach(session.id, files)
      for (let i = 0; i < files.length; i++) count('file-attached')
    }
    // Practice starts with the tags of the lessons its ideas came from, for him to confirm.
    if (practice && targets.length && graph && subjects)
      subjects.inheritTags(session.id, lessonsOf(graph.repo, targets))
    // Practice on a topic he finished a code project in works on a copy of it (12-16 design).
    if (practice && projects) {
      const from = practiceProject(
        {
          goal,
          fromLessons: new Set(targets.length && graph ? lessonsOf(graph.repo, targets) : [])
        },
        repo.listSessions(),
        guessLanguage
      )
      if (from) {
        projects.copy({ kind: 'lesson', id: from.id }, { kind: 'practice', id: session.id })
        repo.updateSession(session.id, { codeLanguage: from.codeLanguage })
        return repo.getSession(session.id) ?? session
      }
    }
    return session
  })

  handle('lesson-options:defaults', () => repo.lessonDefaults())
  handle('projects:suggest-code', () => repo.suggestProjectsForCode())
  handle('projects:set-suggest-code', (p) => {
    if (!isObject(p) || typeof p.on !== 'boolean')
      throw new Error('Say whether to suggest projects.')
    repo.setSuggestProjectsForCode(p.on)
    return repo.suggestProjectsForCode()
  })

  if (graph)
    registerGraphHandlers(
      graph.repo,
      graph.extractor,
      subjects ? { subjects, sessions: repo, reviews } : undefined,
      graph.tidier,
      graph.seenAt
    )

  handle('sessions:set-options', (p) => {
    if (!isObject(p) || typeof p.sessionId !== 'string')
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    const s = repo.getSession(p.sessionId)
    if (!s) throw new Error(tMain('main.app.ipc.lesson_gone'))
    const current = parseLessonOptions({
      model: s.model,
      effort: s.effort,
      persona: s.persona ?? undefined
    })
    const next = parseLessonOptions(p, current)
    // Not lesson activity: it must not make an old lesson his latest on its topic.
    return repo.updateSession(
      s.id,
      {
        model: next.model,
        effort: next.effort,
        ...(next.persona ? { persona: next.persona } : {})
      },
      { touch: false }
    )
  })

  handle('sessions:get', (p) => {
    if (!isObject(p) || typeof p.id !== 'string')
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    const session = repo.getSession(p.id)
    if (!session) return null
    return {
      session,
      messages: repo.listMessages(p.id),
      checks: repo.listChecks(p.id),
      turn: repo.getTurnState(p.id),
      sideThreads: repo.listSideThreads(p.id),
      demos: repo.listDemos(p.id),
      sources: repo.listSources(p.id),
      pageRefs: repo.listPageRefs(p.id),
      graphRun: graph?.repo.getRun('session', p.id) ?? null,
      problems: practiceRepo ? practiceRepo.listProblems(p.id).map(toView) : [],
      project: projectView(session)
    }
  })

  handle('claude:status', async () => {
    // The email is for the sign-in page only; the banner never needs it.
    const status = await claudeStatus({ configDir: claudeConfigDir })
    delete status.email
    return { status, message: signInMessage(status) }
  })

  // Each of these resolves when the teacher's turn has finished; progress arrives as turn:update events.
  handle('turn:start', async (p) => {
    if (!isObject(p) || !isId(p.sessionId))
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    await runner.start(p.sessionId)
  })

  handle('turn:answer', async (p) => {
    if (!isObject(p) || !isId(p.sessionId) || !isId(p.checkId))
      throw new Error(tMain('main.app.ipc.missing_answer_details'))
    await runner.answer(p.sessionId, p.checkId, cleanAnswer(p.answer))
  })

  handle('turn:retry', async (p) => {
    if (!isObject(p) || !isId(p.sessionId))
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    await runner.retry(p.sessionId)
  })
  handle('turn:message', async (p) => {
    if (!isObject(p) || !isId(p.sessionId) || typeof p.text !== 'string')
      throw new Error(tMain('main.app.ipc.missing_message'))
    if (p.text.length > MAX_MESSAGE_LENGTH)
      throw new Error(tMain('main.app.ipc.message_too_long', { max: MAX_MESSAGE_LENGTH }))
    const photos = Array.isArray(p.photoPaths)
      ? p.photoPaths
          .filter((x): x is string => typeof x === 'string')
          .slice(0, MAX_PHOTOS_PER_ANSWER)
      : []
    await runner.message(p.sessionId, p.text, photos)
  })
  handle('turn:jump', async (p) => {
    if (!isObject(p) || !isId(p.sessionId) || typeof p.nodeId !== 'string' || !p.nodeId)
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    await runner.jump(p.sessionId, p.nodeId)
  })
  handle('turn:plan', async (p) => {
    if (!isObject(p) || !isId(p.sessionId))
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    await runner.plan(p.sessionId)
  })
  handle('lesson:style-tip', (p) => {
    if (!isObject(p) || !isId(p.sessionId) || (p.choice !== 'switch' && p.choice !== 'stay'))
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    const s = repo.getSession(p.sessionId)
    if (!s) throw new Error(tMain('main.app.ipc.lesson_gone'))
    const tip = s.styleTip
    // Switching keeps the lesson's shape and changes only its voice, from the next turn.
    const persona =
      p.choice === 'switch' && tip
        ? joinStyle(tip.voice, lessonStyle(s.persona ?? defaultPersona?.('lesson')).shape)
        : undefined
    return repo.updateSession(
      s.id,
      { styleTip: null, ...(persona ? { persona } : {}) },
      { touch: false }
    )
  })
  handle('lesson:directions', (p) => {
    if (!isObject(p) || !isId(p.sessionId))
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    return repo.nextDirections(p.sessionId)
  })
  handle('lesson:extend', async (p) => {
    if (!isObject(p) || !isId(p.sessionId) || typeof p.direction !== 'string')
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    const direction = p.direction.trim()
    if (!direction) throw new Error(tMain('main.app.ipc.missing_message'))
    if (direction.length > MAX_MESSAGE_LENGTH)
      throw new Error(tMain('main.app.ipc.message_too_long', { max: MAX_MESSAGE_LENGTH }))
    await runner.extend(p.sessionId, direction)
  })
  handle('side:ask', async (p) => {
    if (!isObject(p) || !isId(p.sessionId) || typeof p.question !== 'string')
      throw new Error(tMain('main.app.ipc.missing_side_question'))
    const question = p.question.trim()
    const quote = typeof p.quote === 'string' ? p.quote.trim() : ''
    if (!question) throw new Error(tMain('main.app.ipc.write_question_first'))
    if (!quote) throw new Error(tMain('main.app.ipc.select_passage_first'))
    if (question.length > MAX_MESSAGE_LENGTH || quote.length > MAX_QUOTE_LENGTH)
      throw new Error(tMain('main.app.ipc.side_question_too_long'))
    if (typeof p.anchorSeq !== 'number')
      throw new Error(tMain('main.app.ipc.missing_passage_position'))
    await side.ask({
      sessionId: p.sessionId,
      threadId: isId(p.threadId) ? p.threadId : undefined,
      anchorSeq: p.anchorSeq,
      quote,
      question
    })
  })
  handle('turn:stop', (p) => {
    if (!isObject(p) || !isId(p.sessionId))
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    runner.stop(p.sessionId)
  })

  handle('practice:answer', async (p) => {
    if (!isObject(p) || !isId(p.sessionId) || !isId(p.problemId))
      throw new Error(tMain('main.app.ipc.missing_problem'))
    await runner.answerProblem(p.sessionId, p.problemId, cleanAnswer(p.answer))
  })
  const sessionOnly = (p: unknown): string => {
    if (!isObject(p) || !isId(p.sessionId))
      throw new Error(tMain('main.app.ipc.missing_session_id'))
    return p.sessionId
  }
  handle('practice:hint', (p) => runner.askHint(sessionOnly(p)))
  handle('practice:skip', (p) => runner.skipProblem(sessionOnly(p)))
  handle('practice:next', (p) => runner.nextProblem(sessionOnly(p)))
  handle('practice:end', (p) => runner.endPractice(sessionOnly(p)))

  /** Ideas to practise: real graph ids, at most 12. */
  function practiceTargets(v: unknown): number[] {
    if (v === undefined) return []
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'number' || !Number.isInteger(x)))
      throw new Error(tMain('main.app.ipc.choose_ideas'))
    const ids = [...new Set(v as number[])]
    if (ids.length > 12) throw new Error(tMain('main.app.ipc.too_many_ideas'))
    // Ideas deleted since he ticked them are left out; practice starts with the rest.
    return graph ? liveTargets(ids, (id) => !!graph.repo.get(id)) : ids
  }
}
