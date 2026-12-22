import { spawn } from 'node:child_process'
import { app, dialog, shell, BrowserWindow, ipcMain, nativeTheme, protocol } from 'electron'
import { dirname, join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { initDatabase } from './db'
import { dbFailureText } from './app/db-failure'
import { setMainI18n, tMain } from './language/i18n'
import { makeI18n } from '../shared/i18n'
import type { Db } from './db/connection'
import { SessionsRepo } from './db/sessions-repo'
import { registerIpcHandlers } from './lesson/lesson-ipc'
import { TurnRunner } from './engine/turn-runner'
import { stallLimitFor } from './engine/stall-watch'
import { SideRunner } from './engine/side-runner'
import { PersonaLibrary } from './engine/personas'
import { dbSettings, startLanguage } from './language/language-start'
import { registerGraphViewHandlers } from './graph/graph-view-ipc'
import { registerLanguageHandlers } from './language/language-ipc'
import { registerPersonaHandlers, registerVisualSkillHandlers } from './personas/personas-ipc'
import { ensureVisualSkillsFolder, setVisualSkillsFolder } from './engine/visual-skills'
import { registerProfileHandlers } from './setup/profile-ipc'
import { registerFirstRunHandlers, studyTimeOn, tabChoice } from './setup/first-run-ipc'
import { showExtras } from '../core/profile/first-run'
import { rerunIds } from './setup/setup-ipc'
import { makeSetupTools } from './setup/setup-tools'
import { GraphExtractor } from './engine/graph-extractor'
import { GraphRepo } from './db/graph-repo'
import { PracticeRepo } from './db/practice-repo'
import { ReviewsRepo } from './db/reviews-repo'
import { ReviewService } from './review/review-service'
import { registerReviewHandlers } from './review/review-ipc'
import { registerCardHandlers } from './cards/cards-ipc'
import { CardsRepo } from './db/cards-repo'
import { PapersRepo } from './db/papers-repo'
import { SubjectsRepo } from './db/subjects-repo'
import { ProfileRepo } from './db/profile-repo'
import { seedSubjects } from './subjects/seed'
import { InboxRepo } from './db/inbox-repo'
import { registerInboxHandlers } from './inbox/inbox-ipc'
import { localToday } from './today/today-ipc'
import { makeBrief } from './brief/brief-runtime'
import { exitFor, runHiddenBrief, WATCHDOG_MS, type HiddenExit } from './brief/hidden-run'
import type { BriefChannel } from './brief/brief-service'
import { readLook, readTheme, registerHomeHandlers } from './home/home-ipc'
import { StudyClock } from './study/study-clock'
import { registerDictationHandlers } from './dictation/dictation'
import { registerSoundHandlers } from './app/sound-ipc'
import { MarksRepo } from './db/marks-repo'
import { mistakeBrief } from '../core/marks/mistake-brief'
import { recurring } from '../core/marks/topic-stats'
import { registerSubjectsHandlers } from './subjects/subjects-ipc'
import { TrackerWriter } from './papers/tracker-writer'
import { LessonCompactor } from './engine/lesson-compactor'
import { SheetMaker } from './engine/sheet-maker'
import { GraphTidier } from './engine/graph-tidier'
import { GraphNamer } from './engine/graph-namer'
import { GraphCuer } from './engine/graph-cuer'
import { PracticeTools } from './engine/practice-tools'
import { DemoBuilder } from './engine/demo-builder'
import { DEMO_SCHEME, serveDemo, withLook } from './visuals/demo-protocol'
import { checkVisual } from '../core/engine/visual-check'
import { hiddenPage } from './visuals/check-window'
import { registerVisualHandlers } from './visuals/visuals-ipc'
import { appWindows } from './app/windows'
import { LibraryRepo } from './db/library-repo'
import { PdfText } from './library/pdftext'
import { formatSections } from '../core/pipeline/found-sections'
import { SectionsRepo } from './db/sections-repo'
import { formatFound } from '../core/papers/found'
import { SourceText } from './library/source-text'
import { LibraryReader } from './library/library-reader'
import { spotlight } from './library/spotlight'
import { LessonSources } from './library/lesson-sources'
import { loadUpload } from './lesson/uploads'
import { registerAiHandlers } from './ai/ai-ipc'
import { ChatGptConnect } from './ai/chatgpt-connect'
import { registerChatGptHandlers } from './ai/chatgpt-ipc'
import { UsageRepo } from './db/usage-repo'
import { SlipsRepo } from './db/slips-repo'
import { registerSlipsHandlers } from './lesson/slips-ipc'
import { registerUsageHandlers, usageRecorder } from './usage/usage-ipc'
import { ProcessRegistry } from './processes/process-registry'
import { registerClaudeHandlers } from './processes/claude-ipc'
import type { Job } from '../core/processes/claude-processes'
import { runsInBackground, showsDevDockIcon } from '../core/app/launch-mode'
import { TURN_UPDATE_EVENT, type TurnUpdate } from '../shared/ipc'
import {
  FIRST_OPEN_CHOICE,
  hex,
  kitLook,
  lookOf,
  resolveLook,
  type LookChoice
} from '../shared/look'
import { localDate } from '../core/common/dates'
import { appIdentity } from './app/identity'
import { guardContents, guardIpc, isAppUrl } from './app/app-guard'
import { registerSheetHandlers } from './lesson/sheet-ipc'
import { registerPictureProtocols } from './app/protocols'
import { registerLibrary } from './library/register-library'
import { registerTelegram } from './telegram/register-telegram'
import { registerToday } from './today/register-today'
import { registerBrief } from './brief/register-brief'
import { registerAppData } from './app/register-app-data'
import { registerUpdates } from './update/register-updates'
import { registerSetup } from './setup/register-setup'
import { registerPipeline } from './pipeline/register-pipeline'
import type { FilePipeline } from './pipeline/file-pipeline'
import { registerCode } from './code/register-code'
import { registerProjectHandlers } from './code/project-ipc'
import type { CodeRunner } from './code/code-runner'
import { ProjectRepo } from './db/project-repo'
import { registerSearchHandlers } from './search/search-ipc'
import { registerPapers } from './papers/register-papers'
import { registerModelAccess } from './ai/register-model-access'
import { CATALOGUE } from '../core/ai/catalogue'

// Only the app's own page may ask the main process for anything, and no window may navigate away
// from it (a dropped file or a link would otherwise load with the window.lc bridge). Set up before
// any handler registers or any window opens.
const isOwnPage = (url: string): boolean =>
  isAppUrl(url, {
    devUrl: is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined,
    indexFile: join(__dirname, '../renderer/index.html')
  })
guardIpc(ipcMain, isOwnPage)
app.on('web-contents-created', (_e, contents) =>
  guardContents(contents, isOwnPage, (url) => shell.openExternal(url))
)

// Data lives in ~/Library/Application Support/Learning Curve. While developing, use a separate
// "-dev" folder so test lessons never mix with real ones.
// The Trial build (first-run setup design §8) is named "Learning Curve Trial": its own data folder.
const identity = appIdentity(import.meta.env.MAIN_VITE_TRIAL === '1', (name) => {
  app.setName(name) // the name decides the data folder, so it must be set before userData is read
  return app.getPath('userData')
})
app.setName(identity.name)
/** The data folder he started with, before the "-dev" suffix: the brief's job names it. */
const BASE_DATA_DIR = app.getPath('userData')
if (!app.isPackaged) app.setPath('userData', `${app.getPath('userData')}-dev`)

let db: Db | null = null
/** Started by launchd for the daily brief: send it if due, then quit, with no window. */
const BRIEF_MODE = process.argv.includes('--brief')
/**
 * One copy of the app per data folder: a second launch (the Dock and Finder both) focuses the
 * first instead of opening the same database twice. The hidden brief run shares it on purpose.
 */
const SECOND_COPY = !BRIEF_MODE && !app.requestSingleInstanceLock()
if (SECOND_COPY) app.exit(0)
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})
/** The channels the hidden run has sent today's brief to so far. */
const briefSent = new Set<BriefChannel>()
/** When the hidden run's watchdog fires; the run starts no try that could outlast it. */
const BRIEF_DEADLINE = Date.now() + WATCHDOG_MS
// Whatever happens, the hidden run ends: launchd won't start the brief again while it is running.
if (BRIEF_MODE)
  setTimeout(() => {
    if (exitFor(briefSent) === 'keep-notifications') return leaveKeepingNotifications()
    closeDb()
    app.exit(0)
  }, WATCHDOG_MS)

/** Closes the database, folding the write-ahead log back into the main file. Never throws. */
function closeDb(): void {
  try {
    db?.close()
  } catch (e) {
    console.error('[db] close', e instanceof Error ? e.message : e)
  } finally {
    db = null
  }
}

/**
 * Ends the hidden run without withdrawing the notification it posted. On 2026-12-05 the Mac's log
 * showed the 09:05 brief delivered, then app.quit() made Electron log "[app.learningcurve]
 * Removing 1 delivered notifications" 3.3 s later, and it was gone. So the run closes the database
 * and ends with SIGKILL, which runs none of Electron's teardown. Confirmed on a packaged copy
 * (same bundle id) on 2026-12-05: delivered, kept, exit 137, no "Removing" line. The development
 * Electron can't post notifications at all (didGrant: 0), so it can't show this. launchd's
 * calendar job doesn't restart a killed run.
 */
function leaveKeepingNotifications(): void {
  try {
    closeDb()
  } finally {
    process.kill(process.pid, 'SIGKILL')
  }
}

/** A development check running out of sight: window hidden, no Dock icon, never takes focus. */
const BACKGROUND = runsInBackground(process.argv, app.isPackaged)

// Demos are served from their own address, lc-demo://<id>/, so each runs in a sandboxed frame under
// its own strict policy (its own inline code only, no network) instead of inheriting the app's.
// Pages of his library are drawn on demand at lc-page://file-<id>/<page> (?size=large for the
// enlarged view; ?top=&bottom= cut out a band of it): only files in his library index, by number, never a path from the window.
protocol.registerSchemesAsPrivileged([
  DEMO_SCHEME,
  { scheme: 'lc-page', privileges: { standard: true, secure: true } },
  // His saved photos of working, at lc-photo://upload/<year-month>/<file>: only that folder.
  { scheme: 'lc-photo', privileges: { standard: true, secure: true } }
])

/** The learner's look ("Your look" in Settings); the first-open one until the settings are open. */
let lookChoice: () => LookChoice = () => FIRST_OPEN_CHOICE

/** The window's backdrop for the day or night look now showing. */
function backdrop(): string {
  const look = lookOf(lookChoice())
  return hex(resolveLook(look, nativeTheme.shouldUseDarkColors ? 'dark' : 'light').bg)
}

/** The opening plays in the launch's first window only (app/opening.ts). */
let openingAsked = false

function createWindow(): void {
  const opening = openingAsked ? '' : '?opening=1'
  openingAsked = true
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 860,
    minHeight: 560,
    title: identity.title,
    show: false,
    // The scene runs under the title bar; macOS draws its window buttons over the sidebar.
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 16 },
    // Matches the day or night backdrop, so the window never flashes white while loading.
    backgroundColor: backdrop(),
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // The page's own <title> would replace the window's: the Trial keeps its name (design §8).
  if (identity.trial) mainWindow.on('page-title-updated', (e) => e.preventDefault())

  mainWindow.on('ready-to-show', () => {
    if (!BACKGROUND) mainWindow.show()
  })

  // New windows and navigation are handled for every window by guardContents (app-guard.ts).

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + opening)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'), { search: opening })
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  electronApp.setAppUserModelId('app.learningcurve')
  if (BRIEF_MODE || BACKGROUND) app.dock?.hide()
  else if (showsDevDockIcon(process.platform, app.isPackaged, BACKGROUND)) app.dock?.setIcon(icon)

  try {
    db = initDatabase(app.getPath('userData'))
  } catch (e) {
    // His data couldn't be opened: say so (in the Mac's language, since the saved one is in the
    // database) and quit, instead of a Dock icon with no window. Nothing is moved or deleted.
    console.error('[db] could not open:', e)
    if (BRIEF_MODE || BACKGROUND) app.exit(1)
    else {
      setMainI18n(makeI18n(app.getLocale().toLowerCase().startsWith('ru') ? 'ru' : 'en'))
      const text = dbFailureText(e)
      const pick = dialog.showMessageBoxSync({
        type: 'error',
        message: text.message,
        detail: text.detail,
        buttons: text.buttons,
        defaultId: 1,
        cancelId: 1
      })
      const folder = pick === 0 ? shell.openPath(app.getPath('userData')) : Promise.resolve('')
      void folder.finally(() => app.exit(1))
    }
    return
  }
  console.log(`[db] ready at ${app.getPath('userData')}`)
  // The app's language (Russian version design 2026-12-03): his choice, or the Mac's language.
  // Set before anything writes text he reads, the morning brief and startup notes included.
  const language = startLanguage(db, app.getLocale())

  if (BRIEF_MODE) {
    const log = (msg: string): void => console.error('[brief]', msg)
    const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
    void (async () => {
      let how: HiddenExit = 'quit'
      try {
        how = await runHiddenBrief({
          brief: makeBrief(db!),
          wait,
          sent: briefSent,
          log,
          deadline: BRIEF_DEADLINE
        })
      } catch (e) {
        log(e instanceof Error ? e.message : String(e))
      }
      if (how === 'quit') app.quit()
      else leaveKeepingNotifications()
    })()
    return
  }

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const repo = new SessionsRepo(db)
  const subjectsRepo = new SubjectsRepo(db)
  const profileRepo = new ProfileRepo(db)
  seedSubjects(profileRepo, subjectsRepo)
  subjectsRepo.linkPapers()
  // Every Claude this app starts runs in its own process group and is recorded, so Stop, quitting
  // and the next launch can end it (docs/specs/2026-12-01-claude-processes-and-polish-design.md).
  const registry = new ProcessRegistry({
    file: join(app.getPath('userData'), 'claude-processes.json')
  })
  /** What an earlier run left working, stopped at launch; told to him once on home. */
  const swept: Promise<Job[]> = registry.sweep().catch((e) => {
    console.error('[claude] sweep', e instanceof Error ? e.message : e)
    return []
  })
  void swept.then((jobs) => {
    if (jobs.length) console.log(`[claude] stopped ${jobs.length} left from last time`)
  })
  let quitting = false
  // Set once the turn runner is made, below.
  let turns: Pick<TurnRunner, 'busy' | 'stopAll'> | null = null
  app.on('before-quit', (e) => {
    if (quitting || (!registry.list().length && !turns?.busy)) return
    e.preventDefault()
    quitting = true
    // A turn on any service undoes itself before the database closes, not only Claude Code's.
    const stopped = Promise.all([turns?.stopAll(), registry.stopAll()])
    void Promise.race([stopped, new Promise((r) => setTimeout(r, 3500))]).finally(() => app.quit())
  })
  // Numbers about every Claude run, kept on this Mac (first-run setup design §7).
  const usageRepo = new UsageRepo(db)
  usageRepo.prune(new Date())
  // Setup steps and feature counts for the same report; recording never stops what he did.
  const usageRecord = usageRecorder(usageRepo)
  const settingsStore = dbSettings(db)
  lookChoice = () => readLook(settingsStore)
  const { backend, ai, auth, codexProgram, codexLoginEnv } = registerModelAccess({
    repo,
    usageRepo,
    settings: settingsStore,
    identity,
    registry,
    language,
    emit: (u) => emit(u),
    chatgptBusy: () => chatgpt.busy()
  })
  // Live lesson updates go to every open window. A setup conversation that finished also turns
  // the profile into his subjects and the rest (finishSetup is assigned once those exist).
  let finishSetup: (u: TurnUpdate) => void = () => undefined
  const emit = (u: TurnUpdate): void => {
    appWindows().forEach((w) => w.webContents.send(TURN_UPDATE_EVENT, u))
    finishSetup(u)
  }
  const demos = new DemoBuilder({
    repo,
    backend,
    emit,
    language: () => language.get(),
    check: (html, facts) => checkVisual(html, hiddenPage(), { facts })
  })
  registerVisualHandlers(demos, repo)
  app.on('before-quit', () => demos.close())
  const graphRepo = new GraphRepo(db)
  graphRepo.failInterruptedRuns()
  graphRepo.markGraphStart() // first launch with the graph: older lessons stay out of it
  const cardsRepo = new CardsRepo(db)
  const cuer = new GraphCuer({ cards: cardsRepo, backend })
  const extractor = new GraphExtractor({
    graph: graphRepo,
    sessions: repo,
    backend,
    library: {
      getFile: (id) => libraryRepo.getFile(id),
      readPages: (id, pages) => libraryRepo.readPages(id, pages)
    },
    emit: (u) => {
      emit({
        sessionId: u.run.kind === 'session' ? u.run.sourceId : '',
        kind: 'graph',
        data: u.run
      })
      if (u.run.status === 'done' && u.run.added > 0) void cuer.soon()
    }
  })
  const libraryRepo = new LibraryRepo(db)
  const pdfHelper = app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'bin', 'lc-pdftext')
    : join(app.getAppPath(), 'resources', 'bin', 'lc-pdftext')
  const pdf = new PdfText(pdfHelper)
  // The button sounds' files sit in resources/sounds, beside the Swift helpers.
  registerSoundHandlers(join(dirname(dirname(pdfHelper)), 'sounds'))
  // Dictation (run 4): the speech helper sits beside the PDF one.
  const dictation = registerDictationHandlers({
    bin: join(dirname(pdfHelper), 'lc-dictate'),
    settings: settingsStore
  })
  app.on('before-quit', () => dictation.cancel())
  // The library, the teacher and page pictures also read code and text files (2026-12-01).
  const sourceText = new SourceText(pdf)
  const marksRepo = new MarksRepo(db)
  registerSubjectsHandlers({ subjects: subjectsRepo, marks: marksRepo })
  const uploadsDir = join(app.getPath('userData'), 'uploads')
  const practiceRepo = new PracticeRepo(db)
  const reviewsRepo = new ReviewsRepo(db)
  // Summary sheets, made only when he asks (study tools design §6).
  const sheets = new SheetMaker({ repo, backend })
  registerSheetHandlers({ repo, sheets })
  registerLanguageHandlers(language)
  registerAiHandlers({ ai, changed: () => emit({ sessionId: '', kind: 'ai', data: null }) })
  // ChatGPT's Connect: Codex's own `codex login`, watched until the status says ChatGPT.
  const chatgpt = new ChatGptConnect({
    spawn: (file, args, opts) =>
      spawn(file, args, { env: opts.env, stdio: ['pipe', 'pipe', 'pipe'] }),
    codex: codexProgram,
    env: codexLoginEnv,
    status: () => auth.check(),
    now: () => Date.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    onState: (s) => emit({ sessionId: '', kind: 'chatgpt', data: s })
  })
  registerChatGptHandlers({ connect: chatgpt, open: (url) => shell.openExternal(url) })
  // A login still waiting for the browser stops with the app, never left running.
  app.on('before-quit', () => chatgpt.cancel())
  // Tutor personas (design 2026-12-03): the built-ins, and his own files in this folder.
  const personasDir = join(app.getPath('userData'), 'personas')
  const personas = new PersonaLibrary({ dir: personasDir, settings: settingsStore })
  try {
    personas.ensureFolder()
  } catch (e) {
    console.error('[personas] could not make the folder', e)
  }
  // His own visual skills (visual skills Build B): `.md` files beside the built-in four.
  const visualSkillsDir = join(app.getPath('userData'), 'visual-skills')
  setVisualSkillsFolder(visualSkillsDir)
  try {
    ensureVisualSkillsFolder(visualSkillsDir)
  } catch (e) {
    console.error('[visual skills] could not make the folder', e)
  }
  // Long lessons continue from compact notes, to save his usage (study tools design §4).
  const compactor = new LessonCompactor({ repo, backend })
  const libraryReader = new LibraryReader({
    repo: libraryRepo,
    pdf: sourceText,
    spotlight,
    tempDir: app.getPath('temp')
  })
  // Study time can be switched off as a whole in Settings › General: then nothing counts and the
  // tutor neither hears about the sitting nor pauses for it after the probe.
  const timeOn = (): boolean => studyTimeOn(settingsStore)
  const studyClock = new StudyClock({
    db,
    settings: settingsStore,
    today: localToday,
    counting: timeOn
  })
  const slipsRepo = new SlipsRepo(db)
  registerSlipsHandlers({
    slips: slipsRepo,
    sessions: repo,
    provider: () => ai.config().active
  })
  const projectRepo = new ProjectRepo(db)
  // The code runner is made with the code handlers further down; turns only use it later.
  let codeRunner: CodeRunner | null = null
  const runner = new TurnRunner({
    projects: projectRepo,
    // A local model (Ollama, LM Studio) tutoring a project gets the weak-model rule (v0.3.0 §4).
    isLocal: () => CATALOGUE[ai.config().active].local,
    runProject: (r) => {
      if (!codeRunner) throw new Error('The code runner is not ready yet.')
      return codeRunner.runProject(r)
    },
    sitting: () => studyClock.current(),
    pauseForSitting: timeOn,
    personas,
    learner: () => profileRepo.get()?.profile.summary ?? null,
    compact: (id, signal, onActivity) => compactor.notes(id, signal, onActivity),
    subjects: subjectsRepo,
    mistakes: () =>
      mistakeBrief(
        recurring(marksRepo.mistakes(null), localDate()),
        (id) => subjectsRepo.topic(id)?.name ?? id
      ),
    repo,
    backend,
    emit,
    practice: new PracticeTools({
      practice: practiceRepo,
      sessions: repo,
      emit,
      ideas: (ids) =>
        ids.flatMap((id) => {
          const p = graphRepo.get(id)
          return p ? [{ id, text: p.text }] : []
        }),
      reviews: reviewsRepo
    }),
    loadImage: (path) => loadUpload(uploadsDir, path),
    startDemo: (id) => void demos.build(id),
    queueDemos: (ids) => demos.queue(ids),
    onLessonDone: (id) => void extractor.afterLesson(id)?.catch(() => undefined),
    graph: {
      search: (q, limit) =>
        graphRepo.search(q, limit).map((p) => ({
          id: p.id,
          text: p.text,
          from: graphRepo.provenance(p.id).map((s) => s.label)
        }))
    },
    library: libraryReader,
    // The mistake log: slips the tutor reports itself, kept only in his database.
    noteSlip: (slip) => slipsRepo.add({ ...slip, provider: ai.config().active }),
    // A turn silent for longer than this is stopped (longer for slow local models).
    stallLimitMs: () => stallLimitFor(ai.config().active),
    // Real exam questions from his files, for the lesson's subject (pipeline run 2).
    questions: {
      find: (sessionId, a) => {
        const subjectId = subjectsRepo.tags(sessionId)[0]?.subjectId
        if (!subjectId) return null
        const bank = new PapersRepo(db!)
        const found = bank.findQuestions({ subjectId, ...a, limit: a.limit ?? 8 })
        return formatFound(found, (q) => bank.getPastPaper(q.pastPaperId)?.session ?? '')
      }
    },
    // Sections of his notes, slides and photos, for the lesson's subject (pipeline run 5); a
    // lesson with no subject looks in all of them.
    sections: {
      find: (sessionId, a) => {
        const subjectId = subjectsRepo.tags(sessionId)[0]?.subjectId ?? null
        const found = new SectionsRepo(db!).find({ subjectId, ...a, limit: a.limit ?? 8 })
        return formatSections(found, (id) => libraryRepo.getFile(id)?.name ?? '')
      }
    },
    // The first-run setup conversation (first-run setup design 2026-12-04, §3).
    setup: makeSetupTools({
      profile: profileRepo,
      personas,
      isRerun: (id) => rerunIds.has(id),
      fileName: (id) => libraryRepo.getFile(id)?.name ?? null
    })
  })
  turns = runner
  runner.recoverInterrupted() // undo any turn cut off when the app last closed
  repo.failPendingExchanges() // side answers cut off when the app last closed
  repo.failPendingDemos() // demos cut off when the app last closed
  protocol.handle('lc-demo', (req) =>
    serveDemo(req.url, (id) => {
      const html = repo.getDemoHtml(id)
      return html ? withLook(html, kitLook(lookChoice())) : null
    })
  )
  const { drawPage } = registerPictureProtocols({
    uploadsDir,
    pageCache: join(app.getPath('userData'), 'page-cache'),
    library: libraryRepo,
    sourceText
  })
  // The library index reads his PDFs politely (library/register-library.ts).
  const { indexer, libraryService } = registerLibrary({ repo: libraryRepo, sourceText, emit })
  const inboxRepo = new InboxRepo(db)
  registerInboxHandlers({
    inbox: inboxRepo,
    papers: new PapersRepo(db),
    sessions: repo,
    emit: () => emit({ sessionId: '', kind: 'inbox', data: null })
  })
  // Made further down (it needs the indexer); inbox PDFs reach it once it exists.
  let filePipeline: FilePipeline | null = null
  const { telegram, telegramToken } = registerTelegram({
    inbox: inboxRepo,
    settings: settingsStore,
    subjects: subjectsRepo,
    uploadsDir,
    emit,
    pipeline: () => filePipeline
  })

  const todayService = registerToday({
    db,
    subjects: subjectsRepo,
    marks: marksRepo,
    sessions: repo,
    settings: settingsStore,
    emit
  })

  // The daily brief: sent by the open app when due, or by launchd's hidden run when closed.
  const briefService = makeBrief(db, {
    today: todayService,
    onNotifyClick: () => appWindows()[0]?.show()
  })
  registerHomeHandlers({
    graph: graphRepo,
    sessions: repo,
    reviews: reviewsRepo,
    today: todayService,
    deadlines: () => showExtras(profileRepo.get(), tabChoice(settingsStore, 'deadlines')),
    study: studyClock,
    settings: settingsStore,
    localToday,
    applyTheme: (t) => {
      nativeTheme.themeSource = t
      const bg = backdrop()
      for (const w of appWindows()) w.setBackgroundColor(bg)
    }
  })
  registerBrief({
    brief: briefService,
    telegramLinked: () => !!settingsStore.get('tg_chat') && !!telegramToken(),
    baseDataDir: BASE_DATA_DIR
  })

  registerAppData({
    identity,
    registry,
    telegram,
    indexer,
    brief: briefService,
    baseDataDir: BASE_DATA_DIR,
    closeDb: () => {
      db?.close()
      db = null
    }
  })
  // In-app updates: a newer signed release on GitHub, installed on his word.
  registerUpdates({ settings: settingsStore, trial: identity.trial })
  // Lessons left mid-way since last time still taught something worth keeping; then ideas from
  // before names existed are named once (graph conciseness 2026-12-03).
  const namer = new GraphNamer({ graph: graphRepo, backend })
  setTimeout(
    () =>
      void extractor
        .catchUp()
        .catch(() => undefined)
        .then(() => namer.backfill())
        .catch(() => undefined)
        .then(() => cuer.soon()),
    60_000
  )
  app.on('before-quit', () => indexer.stop())
  // Files read into his library on the spot: a lesson's, a past paper's, setup's syllabus.
  const sources = new LessonSources({ sessions: repo, library: libraryRepo, indexer })
  registerIpcHandlers(
    repo,
    runner,
    new SideRunner({ repo, backend, emit, personas }),
    libraryService,
    sources,
    libraryRepo,
    uploadsDir,
    {
      repo: graphRepo,
      extractor,
      tidier: new GraphTidier({ graph: graphRepo, backend }),
      seenAt: () => settingsStore.get('graph_seen_at')
    },
    practiceRepo,
    subjectsRepo,
    reviewsRepo,
    (mode) =>
      mode === 'practice'
        ? personas.practiceDefaultId()
        : mode === 'project'
          ? personas.projectDefaultId()
          : personas.defaultId(),
    usageRecord.count,
    identity.claudeConfigDir,
    // His inbox's photos and PDFs live in the app's data folder; they can still be lesson files.
    (path) => inboxRepo.hasFile(path),
    projectRepo,
    (id) => personas.setProjectDefault(id)
  )
  registerPersonaHandlers({ personas, dir: personasDir })
  registerVisualSkillHandlers({ dir: visualSkillsDir })
  registerProfileHandlers({ profile: profileRepo, subjects: subjectsRepo })
  registerFirstRunHandlers({
    profile: profileRepo,
    settings: settingsStore,
    changed: () => emit({ sessionId: '', kind: 'first-run', data: null })
  })
  registerGraphViewHandlers({ settings: settingsStore })
  const setup = registerSetup({
    db,
    repo,
    profile: profileRepo,
    subjects: subjectsRepo,
    personas,
    settings: settingsStore,
    backend,
    libraryReader,
    sources,
    runner,
    language: () => language.get(),
    usage: usageRecord,
    claudeConfigDir: identity.claudeConfigDir,
    emit
  })
  finishSetup = (u) => setup.onUpdate(u)
  registerReviewHandlers({
    service: new ReviewService({
      reviews: reviewsRepo,
      sessions: repo,
      defaultPersona: () => personas.practiceDefaultId()
    }),
    emit: () => emit({ sessionId: '', kind: 'state', data: null }),
    count: usageRecord.count
  })
  registerCardHandlers({
    cards: cardsRepo,
    reviews: reviewsRepo,
    today: localToday,
    count: usageRecord.count
  })
  registerClaudeHandlers({
    registry,
    stopLesson: (id) => runner.stop(id),
    swept,
    // The leftovers notice is about Claude on his login; the sweep runs whatever teaches.
    notice: () => ai.config().active === 'claude-sub'
  })
  registry.onChange(() => emit({ sessionId: '', kind: 'claude', data: null }))
  const papersRepo = new PapersRepo(db)
  papersRepo.failInterrupted()
  const tracker = new TrackerWriter({
    papers: papersRepo,
    // His first library folder until he picks one.
    folder: () => papersRepo.trackerFolder() ?? libraryRepo.getFolders()[0] ?? null
  })
  // Files he adds (packs and past papers first) are prepared once, in the background.
  filePipeline = registerPipeline({
    db,
    // Apple's on-device labeller sits beside the PDF helper too.
    labelBin: join(dirname(pdfHelper), 'lc-label'),
    papers: papersRepo,
    library: libraryRepo,
    sources,
    indexer,
    subjects: subjectsRepo,
    backend,
    tracker,
    emit,
    pdf,
    settings: settingsStore,
    tempDir: app.getPath('temp')
  })
  codeRunner = registerCode({ count: usageRecord.count })
  registerProjectHandlers({
    projects: projectRepo,
    sessions: repo,
    runner: codeRunner,
    // The hidden io tests of what he is answering: the lesson's waiting check or the open problem.
    hiddenTests: (id) =>
      repo.pendingCheck(id)?.code?.io_tests ?? practiceRepo.openProblem(id)?.code?.io_tests ?? [],
    count: usageRecord.count,
    pickFolder: async () => {
      const r = await dialog.showOpenDialog({
        title: tMain('main.data.project.save_title'),
        buttonLabel: tMain('main.data.project.save_button'),
        properties: ['openDirectory', 'createDirectory']
      })
      return r.canceled ? null : (r.filePaths[0] ?? null)
    }
  })
  registerSearchHandlers(() => db!)
  registerPapers({
    papers: papersRepo,
    library: libraryRepo,
    subjects: subjectsRepo,
    marks: marksRepo,
    graph: graphRepo,
    repo,
    profile: profileRepo,
    personas,
    runner,
    sources,
    tracker,
    pdf,
    backend,
    drawPage,
    uploadsDir,
    count: usageRecord.count,
    emit
  })
  // Settings › Your data › Usage report: numbers only, saved where he chooses (design §7).
  registerUsageHandlers({
    usage: usageRepo,
    appVersion: () => app.getVersion(),
    macos: () => process.getSystemVersion(),
    language: () => language.get(),
    programmeKind: () => profileRepo.get()?.profile.programmeKind ?? null,
    subjectCount: () => subjectsRepo.subjects().length,
    now: () => new Date(),
    documents: app.getPath('documents')
  })

  // His Theme choice, before the first window is made (and so before its backdrop is chosen).
  nativeTheme.themeSource = readTheme(settingsStore)
  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (appWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
// Close the database cleanly so the write-ahead log is folded back into the main file.
app.on('will-quit', () => {
  db?.close()
  db = null
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
