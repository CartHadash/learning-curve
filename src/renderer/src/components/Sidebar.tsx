import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Session } from '../../../core/types'
import type { ClaudeJob } from '../../../shared/ipc'
import { SessionList } from './SessionList'
import { SESSION_FILTERS, type SessionFilter } from './sessionFilter'
import { loadSessionFilter, saveSessionFilter } from './menu-pref'
import { AppMark } from './AppMark'
import { Glyph } from './icons'
import './sidebar.css'

export type Tab = 'learn' | 'deadlines' | 'graph' | 'papers' | 'subjects' | 'settings'

/** The tabs in order; their names come from the dictionaries (`app.sidebar.tabs.<tab>`). */
const TABS: readonly Tab[] = ['learn', 'deadlines', 'graph', 'papers', 'subjects', 'settings']

/** How long the slid-out sidebar stays after the pointer leaves it (design §5.3). */
export const PEEK_HIDE_MS = 300
/** How near the window's left edge (px) the pointer brings it out, and wakes the hint. */
export const EDGE_PX = 12
const NEAR_PX = 90
/** How far from the left edge the card reaches when it is out (its 8 px gap, its width, a little more). */
const REACH_PX = 252

/**
 * The sidebar (fix run B, 2026-12-13): not on the screen and with no button. It slides out over
 * the page when the pointer reaches the window's left edge, and slides away when he picks
 * something or moves off it; the page under it never shifts. A faint short line at the left edge
 * is the hint that it is there. ⌘\ brings it out and holds it for the keyboard: until he picks
 * something, presses the keys again, Esc, or presses beside it.
 */
export function Sidebar(props: {
  tab: Tab | null
  inboxCount: number
  sessions: Session[]
  colours?: Record<string, string>
  selectedId: string | null
  /** Held out: by the shortcut, or for the first-time tour. */
  open: boolean
  onOpenChange: (open: boolean) => void
  onTab: (t: Tab) => void
  onOpenLesson: (id: string) => void
  /** A chat's ⋯ menu: archive or unarchive it, or delete it with its history. */
  onArchiveLesson?: (id: string, archived: boolean) => void
  onDeleteLesson?: (id: string) => void
  /** Claude runs going on now; listed with a Stop each while there are any. */
  jobs?: ClaudeJob[]
  onStopJob?: (id: string) => void
  /** What the library is reading now (already worded), or null. */
  reading?: string | null
  onStopReading?: () => void
  /** Tabs left out of the rail (the others close up). */
  hidden?: readonly Tab[]
  inert?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [filter, setFilterState] = useState<SessionFilter>(() => loadSessionFilter())
  const setFilter = (f: SessionFilter): void => {
    setFilterState(f)
    saveSessionFilter(f)
  }
  const rail = useRef<HTMLElement>(null)
  const [peek, setPeek] = useState(false)
  const [near, setNear] = useState(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelHide = useCallback((): void => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = null
  }, [])
  useEffect(() => cancelHide, [cancelHide])
  /** Where the pointer last was, from the window's left edge (nowhere once it leaves the window). */
  const pointerX = useRef(Infinity)
  /**
   * Slides away in a moment, unless the pointer is still over where the card lies (it may have
   * arrived before the card did) or he is typing in it (the lesson search).
   */
  const hidePeekSoon = useCallback((): void => {
    cancelHide()
    hideTimer.current = setTimeout(() => {
      hideTimer.current = null
      if (pointerX.current <= REACH_PX) return
      const el = document.activeElement
      if (el && rail.current?.contains(el) && el.matches('input:focus-visible')) return
      setPeek(false)
    }, PEEK_HIDE_MS)
  }, [cancelHide])
  const out = props.open || peek
  const { open, onOpenChange } = props
  const peeking = useRef(peek)
  useEffect(() => {
    peeking.current = peek
  }, [peek])

  // The pointer at the window's left edge brings it out; near the edge, the hint wakes. Once the
  // pointer is past where the card lies (or out of the window), it goes again in a moment.
  useEffect(() => {
    const move = (e: PointerEvent): void => {
      pointerX.current = e.clientX
      setNear(e.clientX < NEAR_PX)
      if (e.clientX <= EDGE_PX) {
        setPeek(true)
        cancelHide()
      } else if (e.clientX > REACH_PX && peeking.current && !hideTimer.current) hidePeekSoon()
    }
    const gone = (): void => {
      pointerX.current = Infinity
      setNear(false)
      if (peeking.current) hidePeekSoon()
    }
    window.addEventListener('pointermove', move)
    document.documentElement.addEventListener('mouseleave', gone)
    return () => {
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('mouseleave', gone)
    }
  }, [cancelHide, hidePeekSoon])

  // Held out for the keyboard: the focus goes in (the tab he is on), and comes back after.
  const held = open && !props.inert
  useEffect(() => {
    if (!held) return
    const previous = document.activeElement as HTMLElement | null
    const card = rail.current
    const first =
      card?.querySelector<HTMLElement>('.rail-tab[aria-current="page"]') ??
      card?.querySelector<HTMLElement>('.rail-tab')
    first?.focus({ preventScroll: true })
    const press = (e: MouseEvent): void => {
      if (!card?.contains(e.target as Node)) onOpenChange(false)
    }
    document.addEventListener('mousedown', press)
    return () => {
      document.removeEventListener('mousedown', press)
      if (card?.contains(document.activeElement)) previous?.focus?.()
    }
  }, [held, onOpenChange])

  const away = (): void => {
    cancelHide()
    setPeek(false)
    if (open) onOpenChange(false)
  }
  const pick = (t: Tab): void => {
    away()
    props.onTab(t)
  }
  const openLesson = (id: string): void => {
    away()
    props.onOpenLesson(id)
  }

  return (
    <>
      <div
        className="rail-edge"
        aria-hidden="true"
        data-near={near || undefined}
        data-out={out || undefined}
      />
      <aside
        ref={rail}
        className="rail"
        data-out={out || undefined}
        inert={props.inert || !out || undefined}
        onMouseEnter={() => {
          cancelHide()
          setPeek(true)
        }}
        onMouseLeave={hidePeekSoon}
        // Leaving the search by the keyboard or a press elsewhere lets it go, too.
        onBlur={() => {
          if (!rail.current?.matches(':hover')) hidePeekSoon()
        }}
        onKeyDown={(e) => {
          // A lesson's own menu takes Esc first.
          if (e.key !== 'Escape' || rail.current?.querySelector('.session-menu')) return
          e.stopPropagation()
          away()
        }}
      >
        <div className="rail-top">
          <button
            className="rail-id"
            aria-label={t('app.sidebar.home_label')}
            title={t('app.sidebar.home_title')}
            onClick={() => pick('learn')}
          >
            <AppMark />
            <span className="rail-brand">Learning Curve</span>
          </button>
        </div>

        <nav className="rail-tabs" aria-label={t('app.sidebar.nav')}>
          {TABS.filter((tab) => !props.hidden?.includes(tab)).map((tab) => {
            const label = t(`app.sidebar.tabs.${tab}`)
            const count = tab === 'settings' && props.inboxCount > 0 ? props.inboxCount : 0
            return (
              <button
                key={tab}
                className="rail-tab"
                aria-label={count ? t('app.sidebar.tab_with_new', { label, n: count }) : label}
                aria-current={props.tab === tab ? 'page' : undefined}
                onClick={() => pick(tab)}
              >
                <Glyph name={tab} className="rail-icon" on={props.tab === tab} />
                <span className="rail-label">{label}</span>
                {count > 0 && (
                  <span className="rail-count" aria-hidden="true">
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {((props.jobs && props.jobs.length > 0) || props.reading) && (
          <section className="side-jobs rail-more" aria-labelledby="side-jobs-title">
            <h2 id="side-jobs-title" className="side-jobs-title">
              {t('app.sidebar.jobs_title')}
            </h2>
            <ul>
              {(props.jobs ?? []).map((j) => (
                <li key={j.id} className="side-job">
                  <span className="side-job-dot" aria-hidden="true" />
                  <span className="side-job-label" title={j.job.label}>
                    {j.job.label}
                  </span>
                  <button
                    className="side-job-stop"
                    aria-label={t('app.sidebar.stop_label', { label: j.job.label })}
                    onClick={() => props.onStopJob?.(j.id)}
                  >
                    {t('app.sidebar.stop')}
                  </button>
                </li>
              ))}
              {props.reading && (
                <li className="side-job">
                  <span className="side-job-dot" aria-hidden="true" />
                  <span className="side-job-label">{props.reading}</span>
                  <button
                    className="side-job-stop"
                    aria-label={t('app.sidebar.stop_label', { label: props.reading })}
                    onClick={() => props.onStopReading?.()}
                  >
                    {t('app.sidebar.stop')}
                  </button>
                </li>
              )}
            </ul>
          </section>
        )}

        <div className="side-sessions rail-more">
          <label className="visually-hidden" htmlFor="lesson-search">
            {t('app.sidebar.search_label')}
          </label>
          <input
            id="lesson-search"
            className="side-search"
            type="search"
            aria-label={t('app.sidebar.search_label')}
            placeholder={t('app.sidebar.search_placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="side-filter" role="radiogroup" aria-label={t('app.sidebar.filter_label')}>
            {SESSION_FILTERS.map((f) => (
              <label key={f} className="side-filter-option" data-on={filter === f || undefined}>
                <input
                  type="radio"
                  name="session-filter"
                  className="visually-hidden"
                  aria-label={t(`app.sidebar.filters.${f}`)}
                  checked={filter === f}
                  onChange={() => setFilter(f)}
                />
                {t(`app.sidebar.filters.${f}`)}
              </label>
            ))}
          </div>
          <SessionList
            sessions={props.sessions}
            colours={props.colours}
            selectedId={props.selectedId}
            onSelect={openLesson}
            onArchive={props.onArchiveLesson}
            onDelete={props.onDeleteLesson}
            query={query}
            filter={filter}
          />
        </div>
      </aside>
    </>
  )
}
