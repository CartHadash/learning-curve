import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { clean } from '../subjects/errors'
import type { GraphRun } from '../../../core/graph/types'
import type { GraphMapData, IdeaListItem } from '../../../shared/ipc'
import { ChainsView } from './ChainsView'
import { IdeaCard } from './IdeaCard'
import { TidyPanel } from './TidyPanel'
import { NextIdeaCard } from './NextIdeaCard'
import { ideaLabel } from './viewport'
import { GraphMap } from './GraphMap'
import { ViewPanel } from './ViewPanel'
import { DEFAULT_VIEW, type GraphViewSettings } from '../../../core/graph/view-settings'
import { graphCardIds } from '../../../core/flashcards/cards'
import './graph.css'

/** Where the graph was when a flashcard session started from it, so Done can bring it back. */
export interface GraphBack {
  /** The idea open beside the map or the table. */
  focusId?: number
  /** Started from the Chains tab, with these ideas ticked. */
  tab?: 'chains'
  ticked?: number[]
}

/**
 * Everything his lessons (and files) have left in his graph, drawn as a graph (or as chains):
 * search it, read an idea with its chains, and correct or delete what came out wrong.
 * `sourceId` narrows the Chains tab to that one lesson and lights its ideas in the graph.
 */
export function GraphScreen({
  sourceId,
  focusId,
  onOpenLesson,
  onClearSource,
  onPractise,
  onReview,
  onStartLesson,
  onFlashcards,
  returnFocus,
  initialTab,
  initialTicked,
  onClose
}: {
  sourceId?: string
  focusId?: number
  onOpenLesson: (sessionId: string) => void
  onClearSource?: () => void
  /** Starts a practice session on these ideas. */
  /** Starts practice; a rejected promise is shown under the button. */
  onPractise?: (ids: number[]) => unknown
  /** Starts a review of these fading ideas; a rejected promise is shown like practice's. */
  onReview?: (ids: number[]) => unknown
  /** Starts a new lesson with this goal (a suggested next idea). */
  onStartLesson?: (goal: string) => unknown
  /**
   * Flips these ideas' flashcards. `back` says where the graph was (the open idea, the Chains tab
   * and its ticks), so coming back can show it so. A rejected promise is shown like practice's.
   */
  onFlashcards?: (ids: number[], back: GraphBack) => unknown
  /**
   * Back from a flashcard session: focus goes to "Flip N cards" (or, on Chains, to Flashcards),
   * or else to the open tab.
   */
  returnFocus?: boolean
  /** The tab to open on (Chains, back from flipping its ticked ideas). */
  initialTab?: 'graph' | 'chains'
  /** Ideas ticked in Chains to begin with. */
  initialTicked?: number[]
  /** Leaves the full-window graph (Esc). */
  onClose?: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [practiseError, setPractiseError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState<{ items: IdeaListItem[]; total: number } | null>(null)
  const [selected, setSelected] = useState<number | null>(focusId ?? null)
  const [auto, setAuto] = useState<boolean | null>(null)
  const [failed, setFailed] = useState<GraphRun[]>([])
  const [earlier, setEarlier] = useState(0)
  const [adding, setAdding] = useState(false)
  const [tab, setTab] = useState<'graph' | 'chains'>(initialTab ?? 'graph')
  /** Counts reloads, so the Chains tab reads the graph again after an edit or a delete. */
  const [loads, setLoads] = useState(0)
  const [map, setMap] = useState<GraphMapData | null>(null)
  const [mapFailed, setMapFailed] = useState(false)
  const [tidying, setTidying] = useState(false)
  /** Tidy up is offered only until one tidy-up with section-sized concepts has been applied. */
  const [canTidy, setCanTidy] = useState(false)
  /** The suggested next idea whose card is open (only one card shows at a time). */
  const [selectedNext, setSelectedNext] = useState<number | null>(null)
  const [view, setView] = useState<GraphViewSettings>(DEFAULT_VIEW)
  const [viewOpen, setViewOpen] = useState(false)
  /** Counts the times he reset the view: the map lets go of his dragged dots each time. */
  const [pinsReset, setPinsReset] = useState(0)
  const viewBtn = useRef<HTMLButtonElement>(null)
  const flipBtn = useRef<HTMLButtonElement>(null)
  const tabsRef = useRef<HTMLDivElement>(null)
  const viewWrap = useRef<HTMLDivElement>(null)
  const saved = useRef<GraphViewSettings>(DEFAULT_VIEW)
  const pending = useRef<Partial<GraphViewSettings>>({})
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Sends the view changes still waiting to be saved, if there are any. */
  const saveView = (): void => {
    clearTimeout(saveTimer.current)
    const send = pending.current
    pending.current = {}
    if (Object.keys(send).length === 0) return
    void Promise.resolve(window.lc.invoke('graph:view-set', send)).then(
      (v) => {
        if (v) saved.current = v
      },
      (e: unknown) => {
        console.warn('Could not save the graph view settings', e)
      }
    )
  }
  useEffect(() => {
    let live = true
    void window.lc.invoke('graph:view-get', undefined).then(
      (v) => {
        if (!live || !v) return
        saved.current = v
        setView(v)
      },
      () => undefined
    )
    return () => {
      live = false
      // A change made just before the graph closed is saved, not dropped.
      saveView()
    }
  }, [])
  const changeView = (next: GraphViewSettings): void => {
    const patch: Record<string, unknown> = { ...pending.current }
    for (const k of Object.keys(next) as (keyof GraphViewSettings)[])
      if (next[k] !== saved.current[k]) patch[k] = next[k]
      else delete patch[k]
    pending.current = patch as Partial<GraphViewSettings>
    setView(next)
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(saveView, 300)
  }
  const closeView = (): void => {
    setViewOpen(false)
    viewBtn.current?.focus()
  }
  useEffect(() => {
    if (!viewOpen) return
    const down = (e: MouseEvent): void => {
      if (!viewWrap.current?.contains(e.target as Node)) setViewOpen(false)
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [viewOpen])
  const pick = (id: number | null): void => {
    setSelected(id)
    setSelectedNext(null)
  }

  // Esc leaves the graph. In the search box it first clears the search; other fields (editing an
  // idea) keep Esc for themselves.
  const escState = useRef({
    query,
    onClose,
    open: selected ?? selectedNext,
    tidying,
    viewOpen,
    closeView: (): void => undefined
  })
  // Opening the graph puts focus on its Esc button, inside the dialog.
  const escRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    escRef.current?.focus()
  }, [])
  useEffect(() => {
    escState.current = {
      query,
      onClose,
      open: selected ?? selectedNext,
      tidying,
      viewOpen,
      closeView
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const {
        query: q,
        onClose: close,
        open,
        tidying: inTidy,
        viewOpen: inView,
        closeView: shutView
      } = escState.current
      const el = e.target as HTMLElement | null
      const isSearch =
        el?.classList?.contains('graph-search') && !el.classList.contains('chains-search')
      if (isSearch && q) {
        e.preventDefault()
        setQuery('')
        return
      }
      if (!isSearch && el?.closest?.('input, textarea, [contenteditable="true"]')) return
      // The View panel (when focus has left it for the page), the tidy-up, then an open idea,
      // close first; the next Esc leaves the graph.
      if (inView) {
        e.preventDefault()
        shutView()
        return
      }
      if (inTidy) {
        e.preventDefault()
        setTidying(false)
        return
      }
      if (open !== null) {
        e.preventDefault()
        setSelected(null)
        setSelectedNext(null)
        return
      }
      close?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The first map drawn on this visit still knows which ideas are new; then this visit counts as
  // seen, so the next one splashes only what is learned after it.
  const seenSent = useRef(false)

  const load = useCallback(() => {
    const req = sourceId
      ? { offset: 0, sourceId }
      : query.trim()
        ? { offset: 0, query: query.trim() }
        : { offset: 0 }
    void window.lc.invoke('graph:list', req).then((p) => {
      setPage(p)
      setLoads((n) => n + 1)
    })
    void window.lc.invoke('graph:map', undefined).then(
      (m) => {
        setMapFailed(false)
        if (m) setMap(m)
        if (m && !seenSent.current) {
          seenSent.current = true
          void window.lc.invoke('graph:seen', undefined).catch(() => undefined)
        }
      },
      () => setMapFailed(true)
    )
    void window.lc
      .invoke('graph:tidy-available', undefined)
      .then(setCanTidy, () => setCanTidy(false))
  }, [query, sourceId])

  useEffect(load, [load])
  useEffect(() => {
    void window.lc.invoke('graph:auto', {}).then(setAuto)
    const loadRuns = (): void =>
      void window.lc
        .invoke('graph:runs', undefined)
        .then((runs) => setFailed((runs ?? []).filter((r) => r.status === 'failed')))
    const loadEarlier = (): void =>
      void window.lc
        .invoke('graph:earlier', undefined)
        .then((n) => setEarlier(typeof n === 'number' ? n : 0))
        .catch(() => undefined)
    loadRuns()
    loadEarlier()
    return window.lc.on('turn:update', (u) => {
      if (u.kind !== 'graph') return
      loadRuns()
      loadEarlier()
      load()
    })
  }, [load])

  const total = page?.total ?? 0
  // Search hits (or one lesson's ideas) stand out in the graph; only drawn ones can.
  const drawn = new Set(map?.ideas.map((i) => i.id) ?? [])
  const hits = query.trim()
    ? (page?.items ?? []).map((i) => i.id)
    : sourceId && map
      ? map.ideas.filter((i) => i.sources.includes(`session:${sourceId}`)).map((i) => i.id)
      : []
  const highlight = new Set(hits.filter((id) => drawn.has(id)))
  const matches = query.trim() && page ? page.total : 0
  const older = query.trim() && page ? hits.filter((id) => !drawn.has(id)).length : 0
  const searchNote =
    !query.trim() || !page
      ? null
      : matches === 0
        ? t('graph.screen.no_match')
        : older === 0
          ? null
          : t('graph.screen.older_matches', { count: matches, older })
  // The cards "Flip N cards" turns: the lit ideas, or else the open idea and its neighbours. Only
  // once the map is drawn, so the count doesn't change under his eyes as the links arrive.
  const flipIds =
    onFlashcards && tab === 'graph' && map
      ? graphCardIds({ lit: [...highlight], selected, links: map.links ?? [] })
      : []
  const flashcards = onFlashcards
    ? (ids: number[], from?: 'chains'): void => {
        setPractiseError(null)
        const back: GraphBack = {
          ...(selected !== null ? { focusId: selected } : {}),
          ...(from ? { tab: from, ticked: ids } : {})
        }
        void Promise.resolve(onFlashcards(ids, back)).catch((e: unknown) =>
          setPractiseError(clean(e))
        )
      }
    : undefined
  // Back from a flashcard session, focus goes where he left it: the Flip button, or the open tab
  // when there's nothing to flip now. Once, as soon as the map has come (or failed to). Back on
  // Chains, the table puts it on Flashcards itself once it is read, or hands it to the tab.
  const focusBack = useRef(!!returnFocus && initialTab !== 'chains')
  const [chainsFocus, setChainsFocus] = useState(!!returnFocus && initialTab === 'chains')
  // The ticks he came back with hold for this visit to Chains only, like ticks always have.
  const [chainsTicked, setChainsTicked] = useState(initialTicked)
  useEffect(() => {
    if (!focusBack.current || (!map && !mapFailed)) return
    focusBack.current = false
    const tabNow = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    ;(flipBtn.current ?? tabNow)?.focus()
  })
  const emptyText = query.trim() ? t('graph.screen.no_match') : t('graph.screen.empty')
  const nextOpen = selectedNext !== null ? map?.next?.find((n) => n.id === selectedNext) : null
  const areaName = (areaId: number | null): string | null =>
    (areaId !== null && map?.areas?.find((a) => a.id === String(areaId))?.name) || null
  const reviewOf = (id: number): { fading: boolean; due: string } | null => {
    const i = map?.ideas.find((x) => x.id === id)
    return i?.due ? { fading: !!i.fading, due: i.due } : null
  }
  const detail = (
    <div className="idea-detail">
      {selected !== null ? (
        <IdeaCard
          key={selected}
          id={selected}
          onChanged={load}
          onDeleted={() => {
            setSelected(null)
            load()
          }}
          onOpenLesson={onOpenLesson}
          onClose={() => setSelected(null)}
          review={reviewOf(selected)}
          onReview={
            onReview
              ? () => {
                  setPractiseError(null)
                  void Promise.resolve(onReview([selected])).catch((e: unknown) =>
                    setPractiseError(clean(e))
                  )
                }
              : undefined
          }
          onPractise={
            onPractise
              ? () => {
                  setPractiseError(null)
                  void Promise.resolve(onPractise([selected])).catch((e: unknown) =>
                    setPractiseError(clean(e))
                  )
                }
              : undefined
          }
        />
      ) : nextOpen ? (
        <NextIdeaCard
          key={`next-${nextOpen.id}`}
          idea={nextOpen}
          areaName={areaName(nextOpen.areaId)}
          nameOf={(id) => {
            const i = map?.ideas.find((i) => i.id === id)
            return i ? ideaLabel(i) : null
          }}
          onStartLesson={onStartLesson ? (goal) => void onStartLesson(goal) : undefined}
          onClose={() => setSelectedNext(null)}
          onDismiss={() => {
            setSelectedNext(null)
            void window.lc.invoke('graph:next-dismiss', { id: nextOpen.id }).then(load)
          }}
        />
      ) : (
        page && page.items.length > 0 && <p className="muted idea-pick">{t('graph.screen.pick')}</p>
      )}
    </div>
  )
  return (
    <div className="graph-screen">
      <header className="graph-head">
        {onClose && (
          <button
            ref={escRef}
            className="graph-esc"
            aria-label={t('graph.screen.close_label')}
            onClick={onClose}
          >
            {/* The key's own name, as printed on the keyboard: not translated. */}
            {'Esc'}
          </button>
        )}
        <h1 className="graph-title">{t('graph.screen.title')}</h1>
        <span className="graph-count">
          {sourceId
            ? t('graph.screen.count_from_lesson', { count: total })
            : t('graph.screen.count', { count: total })}
          {sourceId && (
            <>
              {' '}
              <button className="link-button" onClick={onClearSource}>
                {t('graph.screen.show_all')}
              </button>
            </>
          )}
        </span>
        {!sourceId && tab === 'graph' && (
          <input
            type="search"
            className="graph-search"
            aria-label={t('graph.screen.search')}
            placeholder={t('graph.screen.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <div
          ref={tabsRef}
          className="graph-tabs"
          role="tablist"
          aria-label={t('graph.screen.tabs_label')}
        >
          {(['graph', 'chains'] as const).map((which) => (
            <button
              key={which}
              role="tab"
              className="graph-tab"
              aria-selected={tab === which}
              onClick={() => {
                if (which !== tab) setChainsTicked(undefined)
                setTab(which)
              }}
            >
              {which === 'graph' ? t('graph.screen.tab_graph') : t('graph.chains.tab')}
            </button>
          ))}
        </div>
        {flashcards && flipIds.length > 0 && (
          <button
            ref={flipBtn}
            type="button"
            className="btn graph-flip"
            onClick={() => flashcards(flipIds)}
          >
            {t('graph.cards.flip_count', { count: flipIds.length })}
          </button>
        )}
        {practiseError && (
          <p className="error-text graph-practise-error" role="alert">
            {practiseError}
          </p>
        )}
        {canTidy && !sourceId && total > 0 && (
          <button
            className={
              map?.ideas.some((i) => !i.areaId) ? 'btn btn-primary graph-tidy' : 'btn graph-tidy'
            }
            disabled={tidying}
            onClick={() => setTidying(true)}
          >
            {t('graph.screen.tidy_up')}
          </button>
        )}
        <div className="graph-head-end">
          <div className="graph-view" ref={viewWrap}>
            <button
              ref={viewBtn}
              type="button"
              className="btn graph-view-btn"
              aria-haspopup="dialog"
              aria-expanded={viewOpen}
              onClick={() => (viewOpen ? closeView() : setViewOpen(true))}
            >
              {t('graph.view.button')}
            </button>
            {viewOpen && (
              <ViewPanel
                value={view}
                onChange={changeView}
                onReset={() => {
                  void window.lc.invoke('graph:pins-set', { clear: true }).catch((e: unknown) => {
                    console.warn('Could not clear the dots’ places', e)
                  })
                  setPinsReset((n) => n + 1)
                }}
                onClose={closeView}
              />
            )}
          </div>
          <details className="graph-more">
            <summary aria-label={t('graph.screen.more_settings')}>⋯</summary>
            <div className="graph-more-menu">
              <label className="graph-auto">
                <input
                  type="checkbox"
                  checked={auto ?? true}
                  disabled={auto === null}
                  onChange={(e) => {
                    const on = e.target.checked
                    setAuto(on)
                    void window.lc.invoke('graph:auto', { on }).then(setAuto)
                  }}
                />
                {t('graph.screen.auto_add')}
              </label>
            </div>
          </details>
        </div>
      </header>

      {failed.map((r) => (
        <p key={`${r.kind}:${r.sourceId}`} className="graph-failed">
          {r.error ?? t('graph.screen.run_failed')}{' '}
          {(r.kind === 'session' || r.kind === 'file') && (
            <button
              className="link-button"
              onClick={() =>
                void window.lc
                  .invoke('graph:retry', { kind: r.kind, sourceId: r.sourceId })
                  .finally(load)
              }
            >
              {t('graph.screen.retry')}
            </button>
          )}
        </p>
      ))}

      {tidying && (
        <TidyPanel
          textOf={(id) => map?.ideas.find((i) => i.id === id)?.text ?? null}
          onCancel={() => setTidying(false)}
          onDone={() => {
            setTidying(false)
            setSelected(null)
            load()
          }}
        />
      )}

      {!sourceId && earlier > 0 && (
        <div className="graph-earlier">
          <p>{t('graph.screen.earlier', { count: earlier })}</p>
          <button
            className="btn"
            disabled={adding}
            onClick={() => {
              setAdding(true)
              void window.lc.invoke('graph:add-earlier', undefined).catch(() => setAdding(false))
            }}
          >
            {adding ? t('graph.screen.adding') : t('graph.screen.add_earlier', { count: earlier })}
          </button>
        </div>
      )}

      {/* The map stays mounted (hidden) behind the Chains tab, so every dot is where he left it. */}
      {(tab === 'graph' || (map && map.ideas.length > 0)) && (
        <div className="graph-body graph-body-map" hidden={tab !== 'graph'}>
          {map && map.ideas.length > 0 ? (
            <div className="graph-map-wrap">
              {(searchNote || map.total > map.ideas.length) && (
                <div className="graph-notes">
                  {searchNote && <p className="muted graph-note">{searchNote}</p>}
                  {map.total > map.ideas.length && (
                    <p className="muted graph-note">
                      {t('graph.screen.newest', { count: map.total, shown: map.ideas.length })}
                    </p>
                  )}
                </div>
              )}
              <GraphMap
                data={map}
                hidden={tab !== 'graph'}
                view={view}
                pinsResetKey={pinsReset}
                selected={selected}
                highlight={highlight}
                onSelect={pick}
                onClear={() => pick(null)}
                onSelectNext={(id) => {
                  setSelected(null)
                  setSelectedNext(id)
                }}
                onRenameArea={(id, name) =>
                  void window.lc.invoke('graph:area-rename', { id: Number(id), name }).then(load)
                }
              />
            </div>
          ) : (
            <p className="muted">
              {map ? (
                emptyText
              ) : mapFailed ? (
                <>
                  {t('graph.screen.draw_failed')}{' '}
                  <button className="btn btn-quiet" onClick={load}>
                    {t('graph.screen.retry')}
                  </button>
                </>
              ) : (
                t('graph.screen.drawing')
              )}
            </p>
          )}
          {tab === 'graph' && detail}
        </div>
      )}

      {tab === 'chains' && (
        <div className="graph-body">
          <ChainsView
            refreshKey={loads}
            activeId={selected}
            onlySource={sourceId ? `session:${sourceId}` : undefined}
            onOpenIdea={(id) => pick(id)}
            onPractise={onPractise}
            onReview={onReview}
            onFlashcards={flashcards && ((ids) => flashcards(ids, 'chains'))}
            initialTicked={chainsTicked}
            focusFlashcards={chainsFocus}
            onFocusSettled={(focused) => {
              setChainsFocus(false)
              if (!focused)
                tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
            }}
            onDelete={async (ids) => {
              for (const id of ids) await window.lc.invoke('graph:delete', { id })
              if (selected !== null && ids.includes(selected)) setSelected(null)
              load()
            }}
          />
          {detail}
        </div>
      )}
    </div>
  )
}
