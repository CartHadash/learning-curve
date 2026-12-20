import type { ClaudeJob, DeadlineRow, FirstRunState, LibraryView } from '../../shared/ipc'
import { readingLabel } from './components/reading-row'
import './today/today.css'
import { InboxScreen } from './inbox/InboxScreen'
import './inbox/inbox.css'
import { SubjectsScreen } from './subjects/SubjectsScreen'
import { DeadlinesScreen } from './deadlines/DeadlinesScreen'
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ClaudeStatus, Session } from '../../core/types'
import type { LessonOptions } from '../../core/lesson/lesson-options'
import { NewSessionForm } from './components/NewSessionForm'
import { resumeTarget } from './components/sessionFilter'
import { Sidebar, type Tab } from './components/Sidebar'
import { SignInBanner } from './components/SignInBanner'
import { aiBannerMessage } from './components/ai-banner'
import { UpdateBanner } from './components/UpdateBanner'
import { LessonView } from './lesson/LessonView'
import { SettingsScreen } from './settings/SettingsScreen'
import { SETTINGS_SECTIONS, type SettingsSection } from './settings/sections'
import { GraphScreen, type GraphBack } from './graph/GraphScreen'
import { ErrorBoundary } from './components/ErrorBoundary'
import { PracticeView } from './practice/PracticeView'
import { ReviewView } from './practice/ReviewView'
import { CardSession } from './cards/CardSession'
import { PapersScreen } from './papers/PapersScreen'
import { PaperView } from './papers/PaperView'
import { AttemptView } from './papers/AttemptView'
import { ShortcutSheet } from './keyboard/ShortcutSheet'
import { SearchPalette } from './components/SearchPalette'
import { useKeys, useShortcut } from './keyboard/useShortcut'
import { SetupScreen } from './setup/SetupScreen'
import { TitleBar } from './components/TitleBar'
import { RunSetupContext } from './setup/rerun'
import { FirstRunContext, type FirstRunValue } from './first-run/FirstRunContext'
import { AiContext } from './ai/AiContext'
import type { AiView } from '../../core/ai/providers'
import { Tour } from './tour/Tour'
import { STOPS, type Stop } from './tour/stops'
import { LessonStage } from './tour/LessonStage'
import { GraphStage } from './tour/GraphStage'
import { useAppearance } from './home/useAppearance'
import { useMediaQuery } from './scenes/useAppearance'

/** The main area's key for the start screen (the Learn tab, no lesson open). */
const HOME_KEY = 'learn:'

type Panel =
  | { kind: 'settings'; section?: SettingsSection }
  | {
      kind: 'papers'
      paperId?: string
      attemptId?: string
      practise?: { subject: string; topic: string; name: string }
      importPath?: string
    }
  | { kind: 'deadlines' }
  | { kind: 'subjects' }
  /** A flashcard session: these ideas (or the fading ones); `back` is the graph it came from. */
  | { kind: 'cards'; ids?: number[]; back?: GraphAt }
  | null

/** Where the Graph tab is: one lesson's ideas, one idea open, or (back from flashcards) Chains
 * with its ticks. */
type GraphAt = { sourceId?: string } & GraphBack

/** A motion token's length in ms as the stylesheet sets it (0 under reduced motion, or unset). */
function tokenMs(name: string): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const n = parseFloat(v)
  if (!Number.isFinite(n)) return 0
  return v.endsWith('ms') ? n : v.endsWith('s') ? n * 1000 : n
}

/**
 * The gate (first-run setup design 2026-12-04, §1): a new install sees setup and nothing else;
 * an existing one, or one whose status can't be read, goes straight to the app. Nothing shows
 * for the moment it takes to ask, so neither page flashes before the other. Run setup again
 * (Settings, or the start screen's line) shows setup's conversation in place of the app, and
 * finishing or skipping it comes back to the start screen.
 */
export default function App(): JSX.Element | null {
  const [setup, setSetup] = useState<{
    show: boolean
    sessionId: string | null
    session?: Session
  } | null>(null)
  const runSetup = useCallback(
    (session: Session) => setSetup({ show: true, sessionId: session.id, session }),
    []
  )
  useEffect(() => {
    let live = true
    void window.lc.invoke('setup:status', undefined).then(
      (s) => live && setSetup({ show: !!s?.show, sessionId: s?.sessionId ?? null }),
      () => live && setSetup({ show: false, sessionId: null })
    )
    return () => {
      live = false
    }
  }, [])
  if (!setup) return null
  if (setup.show)
    return (
      <SetupScreen
        sessionId={setup.sessionId}
        session={setup.session}
        onDone={() => setSetup({ show: false, sessionId: null })}
      />
    )
  return (
    <RunSetupContext.Provider value={runSetup}>
      <FirstRunGate />
    </RunSetupContext.Provider>
  )
}

/** What Settings › General › What's shown can switch, and how a fresh install starts. */
type Shown = Omit<FirstRunState, 'tour'>
const SHOWN: Shown = {
  deadlines: true,
  papers: true,
  boundaries: false,
  resume: true,
  corner: true,
  time: true
}
/** The stored answer, each part falling back to `was` where it is missing. */
function shownFrom(s: Partial<FirstRunState> | null | undefined, was: Shown = SHOWN): Shown {
  return {
    deadlines: s?.deadlines ?? was.deadlines,
    papers: s?.papers ?? was.papers,
    boundaries: s?.boundaries ?? was.boundaries,
    resume: s?.resume ?? was.resume,
    corner: s?.corner ?? was.corner,
    time: s?.time ?? was.time
  }
}

/**
 * Asks once whether the Deadlines and Papers tabs are shown (first-time tour design 2026-12-05)
 * and whether the tour should run now, and shares the answers. A failed ask leaves both tabs
 * showing, as they always did, and runs no tour.
 */
function FirstRunGate(): JSX.Element {
  const [tabs, setTabs] = useState<Shown | null>(null)
  const [tourAtLaunch, setTourAtLaunch] = useState(false)
  useEffect(() => {
    let live = true
    void window.lc.invoke('firstrun:get', undefined).then(
      (s) => {
        if (!live) return
        setTourAtLaunch(!!s?.tour)
        setTabs(shownFrom(s))
      },
      (e: unknown) => {
        console.warn('The first-run settings could not be read; showing both tabs, no tour:', e)
        if (live) setTabs(SHOWN)
      }
    )
    return () => {
      live = false
    }
  }, [])
  const value = useMemo<FirstRunValue>(
    () => ({
      ...(tabs ?? SHOWN),
      setTab: async (tab, on) => {
        const s = await window.lc.invoke('firstrun:set-tab', { tab, on })
        setTabs((was) => shownFrom(s, { ...(was ?? SHOWN), [tab]: on }))
      },
      // The app below starts the tour itself (it has the screens to clear first).
      startTour: () => undefined
    }),
    [tabs]
  )
  // A switch changed (here or in another window): ask again so it shows at once.
  useEffect(
    () =>
      window.lc.on('turn:update', (u) => {
        if (u.kind !== 'first-run') return
        void Promise.resolve(window.lc.invoke('firstrun:get', undefined)).then(
          (s) => setTabs((was) => shownFrom(s, was ?? SHOWN)),
          () => undefined
        )
      }),
    []
  )
  // Which AI teaches him (Settings › AI model), kept current as he changes it. A failed or
  // missing answer leaves null, which counts as Claude on his login; until the first answer,
  // nothing about his Claude sign-in shows.
  const [ai, setAi] = useState<AiView | null>(null)
  const [aiKnown, setAiKnown] = useState(false)
  useEffect(() => {
    const load = (): void =>
      void Promise.resolve(window.lc.invoke('ai:get', undefined))
        .then(
          (v) => setAi(v ?? null),
          () => setAi(null)
        )
        .finally(() => setAiKnown(true))
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'ai') load()
    })
  }, [])
  // Nothing shows for the moment it takes to ask, so the rail never loses tabs after it appears.
  if (tabs === null) return <></>
  return (
    <FirstRunContext.Provider value={value}>
      <AiContext.Provider value={ai}>
        <MainApp tourAtLaunch={tourAtLaunch} aiKnown={aiKnown} />
      </AiContext.Provider>
    </FirstRunContext.Provider>
  )
}

function MainApp({
  tourAtLaunch,
  aiKnown
}: {
  tourAtLaunch: boolean
  /** Whether `ai:get` has answered (or failed), so the Claude sign-in banner may show. */
  aiKnown: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const { deadlines, papers, corner } = useContext(FirstRunContext)
  const [sessions, setSessions] = useState<Session[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // The sign-in status, worded at render so the banner follows the language.
  const [signIn, setSignIn] = useState<{
    status?: ClaudeStatus
    message: string | null
  } | null>(null)
  // The sidebar held out by ⌘\ (the pointer at the left edge brings it out by itself).
  const [sidebarOpen, setSidebarOpen] = useState(false)
  // A full-width screen over the lesson area: settings, papers or deadlines (null for none).
  const [panel, setPanel] = useState<Panel>(null)
  // While a tab is off, nothing opens its screen.
  const openExtra = (p: Panel): void => {
    if (p?.kind === 'deadlines' ? deadlines : papers) setPanel(p)
  }
  // The Graph tab (it can open on one lesson's ideas or one idea).
  // `fromCards`: back from a flashcard session, so focus goes where he left it.
  const [graph, setGraph] = useState<(GraphAt & { fromCards?: boolean }) | null>(null)
  const graphOpen = graph !== null
  const [helpOpen, setHelpOpen] = useState(false)
  // Photos from the inbox, waiting to be attached to a lesson's open check.
  const [checkPhotos, setCheckPhotos] = useState<{ sessionId: string; uploads: string[] } | null>(
    null
  )
  const [inboxCount, setInboxCount] = useState(0)
  useEffect(() => {
    const count = (): void =>
      void window.lc
        .invoke('inbox:list', undefined)
        .then((d) =>
          setInboxCount(d?.newCount ?? d?.items.filter((i) => i.status === 'new').length ?? 0)
        )
        .catch(() => undefined)
    count()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'inbox') count()
    })
  }, [])
  // The most urgent deadline, for home's "Next due" line.
  const [nextDue, setNextDue] = useState<DeadlineRow | null>(null)
  useEffect(() => {
    const load = (): void =>
      void window.lc
        .invoke('deadlines:list', undefined)
        .then((r) => setNextDue(r?.[0] ?? null))
        .catch(() => undefined)
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'today') load()
    })
  }, [])
  // Fading ideas, for home's Review line (final-version design §8). A verdict, a finished
  // lesson or a graph change can move the count; so can a new day (the hourly "today" tick) and
  // deleting ideas on the Graph tab, which coming back to the window or to home catches.
  const [review, setReview] = useState<{ count: number; minutes: number }>({
    count: 0,
    minutes: 0
  })
  /** Asks for the count again; answers with it, or null if it couldn't be read. */
  const reviewNow = useCallback(
    (): Promise<{ count: number; minutes: number } | null> =>
      Promise.resolve(window.lc.invoke('review:status', undefined)).then(
        (r) => {
          if (r) setReview(r)
          return r ?? null
        },
        () => null
      ),
    []
  )
  const loadReview = useCallback((): void => void reviewNow(), [reviewNow])
  useEffect(() => {
    window.addEventListener('focus', loadReview)
    const off = window.lc.on('turn:update', (u) => {
      if (['phase', 'problem', 'graph', 'today'].includes(u.kind)) loadReview()
    })
    return () => {
      window.removeEventListener('focus', loadReview)
      off()
    }
  }, [loadReview])
  // Ideas are deleted on the Graph tab, which sends no update: recheck on leaving it.
  useEffect(() => {
    if (!graphOpen) loadReview()
  }, [graphOpen, loadReview])
  // Claude runs going on now, for the sidebar's "Agent is working" list.
  const [jobs, setJobs] = useState<ClaudeJob[]>([])
  useEffect(() => {
    const load = (): void =>
      void window.lc
        .invoke('claude:jobs', undefined)
        .then((j) => setJobs(j ?? []))
        .catch(() => undefined)
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'claude') load()
    })
  }, [])
  const stopJob = (id: string): void =>
    void window.lc.invoke('claude:stop', { id }).catch(() => undefined)
  // The library reading a PDF shows as a row in the same list.
  const [reading, setReading] = useState<string | null>(null)
  useEffect(() => {
    void window.lc
      .invoke('library:get', undefined)
      .then((v) => v && setReading(readingLabel(v.status, t)))
      .catch(() => undefined)
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'library') setReading(readingLabel(u.data as LibraryView['status'], t))
    })
  }, [t])
  const stopReading = (): void =>
    void window.lc.invoke('library:stop-reading', undefined).catch(() => undefined)
  // Runs an earlier session left going were stopped at launch; say so once.
  const [leftoverNote, setLeftoverNote] = useState<string | null>(null)
  useEffect(() => {
    void window.lc
      .invoke('claude:leftovers', undefined)
      // Given once: a second ask (StrictMode runs this twice) gets null and must not hide it.
      .then((n) => n && setLeftoverNote(n))
      .catch(() => undefined)
  }, [])
  const closeHelp = useCallback(() => setHelpOpen(false), [])

  // Back on home from a flashcard session: "Flip cards" takes the focus as home appears. The line
  // takes it only on arrival (or when this turns on), and any way out of home turns it off.
  const [flipFocus, setFlipFocus] = useState(false)
  const openLesson = (id: string | null): void => {
    setGraph(null)
    setPanel(null)
    setSelectedId(id)
    setFlipFocus(false)
  }
  // Home, optionally starting in practice or with the cursor in the goal box.
  const [homeMode, setHomeMode] = useState<'teach' | 'practice' | undefined>(undefined)
  const [focusSignal, setFocusSignal] = useState(0)
  const [homeAutoFocus, setHomeAutoFocus] = useState(false)
  const openHome = (opts: { mode?: 'teach' | 'practice'; focus?: boolean } = {}): void => {
    openLesson(null)
    setHomeMode(opts.mode)
    // Focus on arrival (home mounts fresh from another screen) and on repeat presses (it doesn't).
    setHomeAutoFocus(!!opts.focus)
    if (opts.focus) setFocusSignal((n) => n + 1)
  }
  /** A flashcard session over the main area: these ideas, or without them the fading ones. */
  const openCards = (ids?: number[], back?: GraphAt): void => {
    setGraph(null)
    setPanel({ kind: 'cards', ids, back })
  }
  /** The session is over: back to the graph it came from, or home, with the count read again. */
  const closeCards = (back?: GraphAt): void => {
    if (back) {
      loadReview()
      setPanel(null)
      setGraph({ ...back, fromCards: true })
      return
    }
    // Home once the count is in, so focus can go to "Flip cards" if the line is still there, or
    // to the goal box if nothing is fading any more.
    void reviewNow().then((r) => {
      // He went somewhere else meanwhile: leave him there.
      if (panelNow.current?.kind !== 'cards') return
      // With the mark hidden in Settings, the box takes it instead.
      const toMark = corner && !!r && r.count > 0
      openHome({ focus: !toMark })
      if (toMark) setFlipFocus(true)
    })
  }
  const openTab = (t: Tab): void => {
    if (t === 'learn') return openHome({ focus: true })
    if (t === 'graph') return setGraph({})
    if ((t === 'deadlines' && !deadlines) || (t === 'papers' && !papers)) return
    setGraph(null)
    setPanel({ kind: t })
  }
  useShortcut('new-lesson', () => openHome({ mode: 'teach', focus: true }))
  useShortcut('toggle-sidebar', () => setSidebarOpen((o) => !o))
  const [searching, setSearching] = useState(false)
  useShortcut('search', () => setSearching((s) => !s))
  useShortcut('tab-1', () => openTab('learn'))
  useShortcut('tab-2', () => deadlines && openTab('deadlines'))
  useShortcut('tab-3', () => openTab('graph'))
  useShortcut('tab-4', () => papers && openTab('papers'))
  useShortcut('tab-5', () => openTab('settings'))
  useShortcut('help', () => setHelpOpen(true), !helpOpen)

  // The first-time tour (first-time experience design 2026-12-05, §1). It runs at launch when the
  // main process says so, and from Settings › General whenever he asks. While it runs, the main
  // area shows the start screen or an example stage for the stop, the sidebar marks the stop's
  // tab, and nothing behind the card can be reached (the card is aria-modal, so the app's
  // shortcuts stand aside too).
  const appearance = useAppearance().value
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  // Unread yet counts as still, so a Motion-off learner never sees a first frame move.
  const motion = !!appearance && appearance.motion !== false && !reducedMotion
  // `run` remounts the tour from stop 1 each time it starts; `leaving` while it fades out.
  const [touring, setTouring] = useState<{ run: number; leaving: boolean } | null>(() =>
    tourAtLaunch ? { run: 1, leaving: false } : null
  )
  const [tourStop, setTourStop] = useState<Stop | null>(() => (tourAtLaunch ? STOPS[0] : null))
  const leaveTimer = useRef(0)
  useEffect(() => () => clearTimeout(leaveTimer.current), [])
  const startTour = (): void => {
    clearTimeout(leaveTimer.current)
    openHome()
    setHelpOpen(false)
    setSearching(false)
    setTourStop(STOPS[0])
    setTouring((r) => ({ run: (r?.run ?? 0) + 1, leaving: false }))
  }
  // The screen the tour ends on keeps its quiet entrance, so it doesn't slide in a second time.
  const [calmKey, setCalmKey] = useState<string | null>(null)
  /** Done or Skip: the flag is stored, the start screen is back, and the overlay fades away. */
  const endTour = (): void => {
    void window.lc
      .invoke('firstrun:tour-done', undefined)
      .catch((e: unknown) => console.warn('The tour could not be marked as seen:', e))
    setTourStop(null)
    const finish = (): void => {
      setTouring(null)
      setTourStop(null)
      setCalmKey(HOME_KEY)
      // The main area is reachable again in the same render, so the box can take the cursor.
      openHome({ focus: true })
    }
    const fade = motion ? tokenMs('--dur-pop-out') : 0
    if (fade <= 0) return finish()
    setTouring((r) => r && { ...r, leaving: true })
    leaveTimer.current = window.setTimeout(finish, fade)
  }
  // Esc leaves the field he is typing in, so the bare-key shortcuts work again.
  // The graph handles Esc itself (its search clears first).
  useKeys((e, typing) => {
    if (e.key !== 'Escape' || !typing) return false
    const el = document.activeElement as HTMLElement
    if (el.closest('.graph-page')) return false
    el.blur()
    return true
  })

  // Each lesson's subject colour for the sidebar dots (nothing if it can't be read).
  const [colours, setColours] = useState<Record<string, string>>({})
  const loadColours = useCallback(() => {
    void window.lc
      .invoke('sessions:colours', undefined)
      .then((c) => setColours(c ?? {}))
      .catch(() => undefined)
  }, [])
  useEffect(() => {
    loadColours()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'phase' || u.kind === 'state') loadColours()
    })
  }, [loadColours])
  // The tab the sidebar marks: Inbox lives inside Settings; flashcards belong to the Graph tab
  // when they came from it, else to Learn.
  const tab: Tab | null = graph
    ? 'graph'
    : panel?.kind === 'papers' || panel?.kind === 'deadlines' || panel?.kind === 'subjects'
      ? panel.kind
      : panel?.kind === 'cards'
        ? panel.back
          ? 'graph'
          : 'learn'
        : panel
          ? 'settings'
          : !selectedId
            ? 'learn'
            : null

  const contentKey = `${panel?.kind === 'cards' ? 'cards' : (tab ?? 'lesson')}:${selectedId ?? ''}`
  if (!touring && calmKey !== null && calmKey !== contentKey) setCalmKey(null)
  const quiet = touring !== null || calmKey === contentKey
  const entrance = quiet ? (motion ? 'tour-screen' : '') : 'page-enter'
  // The tour's stop counts only while the tour runs: once it is ending (fading out) or gone, the
  // real screens are back whatever stop was last asked for.
  const liveStop = touring && !touring.leaving ? tourStop : null
  // The stage the tour shows in place of the start screen, if any.
  const stage = liveStop?.screen === 'home' ? null : liveStop

  const refreshSessions = useCallback(async () => {
    setSessions(await window.lc.invoke('sessions:list', undefined))
    loadColours()
  }, [loadColours])

  // Load the lesson list and the sign-in status when the window opens, and keep the list's
  // phase labels current as lessons move on.
  useEffect(() => {
    void window.lc.invoke('sessions:list', undefined).then(setSessions)
    void window.lc.invoke('claude:status', undefined).then((r) => setSignIn(r))
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'phase' || u.kind === 'state')
        void window.lc.invoke('sessions:list', undefined).then(setSessions)
    })
  }, [])
  // The sign-in banner is about Claude on his own login: it shows only while that teaches, and a
  // change of AI asks for the sign-in again.
  const ai = useContext(AiContext)
  useEffect(
    () =>
      window.lc.on('turn:update', (u) => {
        if (u.kind === 'ai')
          void Promise.resolve(window.lc.invoke('claude:status', undefined))
            .then((r) => setSignIn(r))
            .catch(() => undefined)
      }),
    []
  )

  async function createSession(
    goal: string,
    sources: string[],
    options: LessonOptions,
    practice?: { targets: number[] },
    /** From his own words: the start box or a floating idea (the tutor may suggest a style). */
    ownStart = false,
    /** Project mode: a lesson he finishes by making something (v0.3.0). */
    project = false
  ): Promise<void> {
    const { mode: _mode, ...choice } = options
    void _mode
    const s = await window.lc.invoke('sessions:create', {
      goal,
      sources,
      ...choice,
      ...(practice
        ? { kind: 'practice' as const, targets: practice.targets }
        : { ownStart, ...(project ? { project: true } : {}) })
    })
    setGraph(null)
    setPanel(null)
    await refreshSessions()
    setSelectedId(s.id)
    // The first turn runs in the background; the lesson screen follows it through live updates.
    void window.lc.invoke('turn:start', { sessionId: s.id }).catch(() => undefined)
  }

  /** Starts a review of the most overdue ideas, or of the given ones, and opens it. */
  async function startReview(ids?: number[]): Promise<void> {
    const s = await window.lc.invoke('review:start', ids ? { ids } : {})
    setGraph(null)
    setPanel(null)
    await refreshSessions()
    setSelectedId(s.id)
    void window.lc.invoke('turn:start', { sessionId: s.id }).catch(() => undefined)
  }

  // A chat's ⋯ menu (small fixes 2026-12-03). Deleting the open chat goes Home first, so the
  // lesson view lets go of it before it disappears.
  const [chatError, setChatError] = useState<string | null>(null)
  const archiveLesson = (id: string, archived: boolean): void => {
    setChatError(null)
    void window.lc
      .invoke('sessions:archive', { id, archived })
      .catch(() => setChatError(t('app.shell.archive_failed')))
      .finally(() => void refreshSessions())
  }
  const deleteLesson = (id: string): void => {
    setChatError(null)
    if (selectedId === id) openHome()
    void window.lc
      .invoke('sessions:delete', { id })
      .catch((e: unknown) =>
        setChatError(
          e instanceof Error
            ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
            : t('app.shell.delete_failed')
        )
      )
      .finally(() => void refreshSessions())
  }

  // Turning a tab off while its screen is open goes home for real (the panel and any lesson
  // behind it are cleared), so turning it on again brings nothing back.
  const firstRun = useContext(FirstRunContext)
  // The panel as it is after the change lands, not as it was when the click happened.
  const panelNow = useRef(panel)
  useEffect(() => {
    panelNow.current = panel
  })
  const firstRunHere: FirstRunValue = {
    ...firstRun,
    startTour,
    setTab: async (which, on) => {
      await firstRun.setTab(which, on)
      if (!on && panelNow.current?.kind === which) openHome()
    }
  }

  const hiddenTabs: readonly Tab[] | undefined =
    deadlines && papers
      ? undefined
      : [...(deadlines ? [] : ['deadlines' as const]), ...(papers ? [] : ['papers' as const])]

  return (
    <FirstRunContext.Provider value={firstRunHere}>
      <div className="app">
        <TitleBar />
        <Sidebar
          tab={touring ? (liveStop?.tab ?? 'learn') : tab}
          inert={touring !== null}
          hidden={hiddenTabs}
          inboxCount={inboxCount}
          sessions={sessions}
          colours={colours}
          selectedId={panel ? null : selectedId}
          // While the tour runs, each stop says whether the sidebar is out: it points at its tabs,
          // except on the lesson stops, where it would cover the plan tree. Out as it fades away.
          open={touring ? (liveStop?.sidebar ?? true) : sidebarOpen}
          onOpenChange={setSidebarOpen}
          onTab={openTab}
          onOpenLesson={openLesson}
          onArchiveLesson={archiveLesson}
          onDeleteLesson={deleteLesson}
          jobs={jobs}
          onStopJob={stopJob}
          reading={reading}
          onStopReading={stopReading}
        />
        <main className="main" inert={touring !== null || undefined}>
          {stage?.screen === 'lesson' && (
            <LessonStage confidenceShown={stage.id === 'checks'} motion={motion} />
          )}
          {stage?.screen === 'graph' && (
            <GraphStage fadingShown={stage.id === 'fading'} motion={motion} />
          )}
          {!stage && graph && (
            <div className="graph-page page-enter" aria-label={t('app.shell.graph_page')}>
              <ErrorBoundary key={`graph:${graph.sourceId ?? ''}:${graph.focusId ?? ''}`}>
                <GraphScreen
                  key={`${graph.sourceId ?? 'all'}:${graph.focusId ?? ''}`}
                  sourceId={graph.sourceId}
                  focusId={graph.focusId}
                  onOpenLesson={openLesson}
                  onClearSource={() => setGraph({})}
                  onPractise={(targets) =>
                    window.lc
                      .invoke('lesson-options:defaults', undefined)
                      .then((o) => createSession('', [], o, { targets }))
                  }
                  onReview={(ids) => startReview(ids)}
                  onFlashcards={(ids, back) =>
                    openCards(ids, { sourceId: graph.sourceId, ...back })
                  }
                  returnFocus={graph.fromCards}
                  initialTab={graph.tab}
                  initialTicked={graph.ticked}
                  onStartLesson={(goal) =>
                    window.lc
                      .invoke('lesson-options:defaults', undefined)
                      .then((o) => createSession(goal, [], o))
                  }
                />
              </ErrorBoundary>
            </div>
          )}
          {!stage && !graphOpen && (
            <div
              key={contentKey}
              className={`${panel || selectedId ? 'content wide' : 'content start'} ${entrance}`}
            >
              <SignInBanner message={aiKnown ? aiBannerMessage(ai, signIn, t) : null} />
              <UpdateBanner />
              {chatError && (
                <div className="banner banner-row" role="alert">
                  <span>{chatError}</span>
                  <button className="btn btn-quiet" onClick={() => setChatError(null)}>
                    {t('app.shell.dismiss')}
                  </button>
                </div>
              )}
              {leftoverNote && (
                <div className="banner banner-row" role="status">
                  <span>{leftoverNote}</span>
                  <button className="btn btn-quiet" onClick={() => setLeftoverNote(null)}>
                    {t('app.shell.dismiss')}
                  </button>
                </div>
              )}
              <ErrorBoundary key={`${panel?.kind ?? ''}:${selectedId ?? 'home'}`}>
                {panel?.kind === 'cards' ? (
                  <CardSession
                    key={panel.ids?.join(',') ?? 'fading'}
                    ids={panel.ids}
                    onDone={() => closeCards(panel.back)}
                  />
                ) : panel?.kind === 'deadlines' ? (
                  <DeadlinesScreen
                    onStartLesson={(title) =>
                      void window.lc
                        .invoke('lesson-options:defaults', undefined)
                        .then((o) => createSession(t('app.shell.deadline_goal', { title }), [], o))
                    }
                    onOpenSettings={() => setPanel({ kind: 'settings', section: 'connections' })}
                    onReview={(ids) => void startReview(ids)}
                  />
                ) : panel?.kind === 'settings' ? (
                  <SettingsScreen
                    section={
                      panel.section && SETTINGS_SECTIONS.includes(panel.section)
                        ? panel.section
                        : 'general'
                    }
                    onSection={(section) => setPanel({ kind: 'settings', section })}
                    inboxCount={inboxCount}
                    inbox={
                      <InboxScreen
                        onOpenAttempt={
                          papers
                            ? (paperId, attemptId) =>
                                openExtra({ kind: 'papers', paperId, attemptId })
                            : undefined
                        }
                        onAnswerCheck={(sessionId, uploads) => {
                          setCheckPhotos({ sessionId, uploads })
                          openLesson(sessionId)
                        }}
                        onImportPastPaper={
                          papers
                            ? (importPath) => openExtra({ kind: 'papers', importPath })
                            : undefined
                        }
                      />
                    }
                  />
                ) : panel?.kind === 'subjects' ? (
                  <SubjectsScreen
                    onPractise={
                      papers
                        ? (subjectId, topic, name) =>
                            openExtra({
                              kind: 'papers',
                              practise: { subject: subjectId, topic, name }
                            })
                        : undefined
                    }
                  />
                ) : panel?.kind === 'papers' ? (
                  panel.attemptId ? (
                    <AttemptView
                      attemptId={panel.attemptId}
                      onDone={() => undefined}
                      onPractise={(sessionId) => {
                        void refreshSessions()
                        openLesson(sessionId)
                      }}
                    />
                  ) : panel.paperId ? (
                    <PaperView
                      paperId={panel.paperId}
                      onBack={() => setPanel({ kind: 'papers' })}
                      onSit={(attemptId) =>
                        setPanel({ kind: 'papers', paperId: panel.paperId, attemptId })
                      }
                    />
                  ) : (
                    <PapersScreen
                      key={
                        panel.practise
                          ? `${panel.practise.subject}:${panel.practise.topic}`
                          : (panel.importPath ?? 'papers')
                      }
                      practise={panel.practise}
                      importPath={panel.importPath}
                      onOpenPaper={(paperId) => setPanel({ kind: 'papers', paperId })}
                    />
                  )
                ) : selectedId && sessions.find((s) => s.id === selectedId)?.review ? (
                  <ReviewView key={selectedId} sessionId={selectedId} />
                ) : selectedId && sessions.find((s) => s.id === selectedId)?.kind === 'practice' ? (
                  <PracticeView key={selectedId} sessionId={selectedId} />
                ) : selectedId ? (
                  <LessonView
                    key={selectedId}
                    sessionId={selectedId}
                    colour={colours[selectedId] ?? null}
                    checkPhotos={
                      checkPhotos?.sessionId === selectedId ? checkPhotos.uploads : undefined
                    }
                    onCheckPhotosTaken={() => setCheckPhotos(null)}
                    onOpenGraph={(sourceId) => setGraph({ sourceId })}
                    onOpenAiSettings={() => setPanel({ kind: 'settings', section: 'ai' })}
                  />
                ) : (
                  <NewSessionForm
                    onCreate={(goal, sources, options, practice, project) =>
                      createSession(goal, sources, options, practice, true, project)
                    }
                    resume={resumeTarget(sessions)}
                    onResume={openLesson}
                    nextDue={deadlines ? nextDue : null}
                    review={{
                      ...review,
                      // A start that fails (nothing fading any more) rechecks, so the line goes.
                      onStart: () => void startReview().catch(loadReview),
                      onFlip: () => openCards(),
                      focusFlip: flipFocus
                    }}
                    onDeadlines={deadlines ? () => openTab('deadlines') : undefined}
                    initialMode={homeMode}
                    focusSignal={focusSignal}
                    autoFocus={homeAutoFocus}
                    paused={touring !== null}
                    pulse={touring && liveStop?.id === 'start' && motion ? touring.run : undefined}
                  />
                )}
              </ErrorBoundary>
            </div>
          )}
        </main>
        {touring && (
          <div className="tour-host" data-leaving={touring.leaving || undefined}>
            <Tour key={touring.run} motion={motion} onStop={setTourStop} onEnd={endTour} />
          </div>
        )}
        {helpOpen && <ShortcutSheet onClose={closeHelp} />}
        {searching && (
          <SearchPalette
            onClose={() => setSearching(false)}
            onLesson={openLesson}
            onIdea={(id) => setGraph({ focusId: id })}
            onFile={(id) => void window.lc.invoke('library:open-file', { fileId: id })}
          />
        )}
      </div>
    </FirstRunContext.Provider>
  )
}
