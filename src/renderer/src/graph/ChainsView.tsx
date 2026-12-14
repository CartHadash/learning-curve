import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChainIdea, ChainSource } from '../../../shared/ipc'
import { dueDay, shortDay } from '../../../core/common/dates'
import { clean } from '../subjects/errors'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { useLocale } from '../app/language'

/** How many ideas he can tick at once: practice and review take at most this many. */
const CAP = 12

type SortKey = 'name' | 'ideas' | 'date'
type Chain = ChainSource['chains'][number]

const label = (i: ChainIdea): string => i.name?.trim() || i.text
const hits = (i: ChainIdea, q: string): boolean =>
  (i.name ?? '').toLowerCase().includes(q) || i.text.toLowerCase().includes(q)
const chainHits = (c: Chain, q: string): boolean =>
  c.premises.some((p) => hits(p, q)) ||
  hits(c.conclusion, q) ||
  (c.note ?? '').toLowerCase().includes(q)
const chainIdeas = (c: Chain): ChainIdea[] => [...c.premises, c.conclusion]
const sourceIdeas = (s: ChainSource): number[] => [
  ...new Set([
    ...s.chains.flatMap((c) => chainIdeas(c).map((i) => i.id)),
    ...s.alone.map((i) => i.id)
  ])
]

/** A tick box that can show "some of these" (a lesson or chain with part of its ideas ticked). */
function Tick({
  checked,
  some,
  disabled,
  name,
  onChange
}: {
  checked: boolean
  some: boolean
  disabled: boolean
  name: string
  onChange: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !checked
  }, [some, checked])
  return (
    <input
      ref={ref}
      type="checkbox"
      className="idea-tick"
      aria-label={t('graph.chains.tick', { name })}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
    />
  )
}

/**
 * Everything he has learned as a table of three levels: a lesson (or imported file), the
 * reasoning chains it taught, and the ideas in each chain (plus those in no chain). Sortable,
 * searchable, with tick boxes for practising, reviewing, flipping or deleting ideas in bulk.
 */
export function ChainsView({
  onOpenIdea,
  onPractise,
  onReview,
  onFlashcards,
  onDelete,
  activeId,
  refreshKey,
  onlySource,
  initialTicked,
  focusFlashcards,
  onFocusSettled
}: {
  onOpenIdea: (id: number) => void
  onPractise?: (ids: number[]) => unknown
  onReview?: (ids: number[]) => unknown
  /** Flips the ticked ideas' flashcards; a rejected promise is shown like practice's. */
  onFlashcards?: (ids: number[]) => unknown
  onDelete: (ids: number[]) => Promise<void>
  /** The idea whose card is open beside the table. */
  activeId?: number | null
  /** Changes when the graph has changed underneath (an idea edited or deleted). */
  refreshKey?: number
  /** Shows only this lesson or file (a key like "session:<id>"), open to begin with. */
  onlySource?: string
  /** Opens in Select mode with these ideas ticked (back from flipping them). */
  initialTicked?: number[]
  /** Once the table is read, focus goes to Flashcards; `onFocusSettled` says whether it could. */
  focusFlashcards?: boolean
  onFocusSettled?: (focused: boolean) => void
}): JSX.Element {
  const { t } = useTranslation()
  const locale = useLocale()
  const [data, setData] = useState<ChainSource[] | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'date',
    dir: 'desc'
  })
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [selecting, setSelecting] = useState(() => !!initialTicked?.length)
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(initialTicked))
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Set when reading the chains failed before anything was shown; Retry reads them again. */
  const [loadFailed, setLoadFailed] = useState(false)
  const [retries, setRetries] = useState(0)
  const flashBtn = useRef<HTMLButtonElement>(null)
  // Focus goes to Flashcards once, after the first read (ticks of ideas now gone are dropped then).
  const focusPending = useRef(!!focusFlashcards)
  useEffect(() => {
    if (!focusFlashcards || !focusPending.current || (data === null && !loadFailed)) return
    focusPending.current = false
    flashBtn.current?.focus()
    onFocusSettled?.(!!flashBtn.current)
  })

  useEffect(() => {
    let live = true
    void window.lc.invoke('graph:chains', undefined).then(
      (d) => {
        if (!live || !Array.isArray(d)) return
        setLoadFailed(false)
        setData(d)
        // Ideas that are gone (deleted, folded by a tidy-up) are no longer ticked.
        const known = new Set(d.flatMap((s) => [...sourceIdeas(s)]))
        setTicked((prev) => {
          const next = new Set([...prev].filter((id) => known.has(id)))
          return next.size === prev.size ? prev : next
        })
      },
      () => {
        // A failed refresh keeps the table he already has; only a first load says so.
        if (live) setLoadFailed(true)
      }
    )
    return () => {
      live = false
    }
  }, [refreshKey, retries])

  const q = query.trim().toLowerCase()
  const shown = useMemo(() => {
    const keep: ChainSource[] = []
    for (const s of data ?? []) {
      if (onlySource && s.key !== onlySource) continue
      if (!q || s.label.toLowerCase().includes(q)) {
        keep.push(s)
        continue
      }
      const chains = s.chains.filter((c) => chainHits(c, q))
      const alone = s.alone.filter((i) => hits(i, q))
      if (chains.length > 0 || alone.length > 0) keep.push({ ...s, chains, alone })
    }
    const sign = sort.dir === 'asc' ? 1 : -1
    return keep.sort((a, b) => {
      // Ideas without a lesson stay at the end, whatever the sort.
      if ((a.key === 'none') !== (b.key === 'none')) return a.key === 'none' ? 1 : -1
      const by =
        sort.key === 'name'
          ? a.label.localeCompare(b.label)
          : sort.key === 'ideas'
            ? a.ideas - b.ideas
            : a.newest.localeCompare(b.newest)
      return sign * by || a.label.localeCompare(b.label)
    })
  }, [data, q, sort, onlySource])

  const toggle = (key: string): void =>
    setOpen((o) => {
      const next = new Set(o)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const sortBy = (key: SortKey): void =>
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' }
    )
  const tickGroup = (ids: number[]): void => {
    setConfirming(false)
    setTicked((prev) => {
      const next = new Set(prev)
      if (ids.every((id) => next.has(id))) for (const id of ids) next.delete(id)
      else for (const id of ids) next.add(id)
      return next
    })
  }
  const tickProps = (ids: number[], name: string): Parameters<typeof Tick>[0] => {
    const have = ids.filter((id) => ticked.has(id)).length
    const all = ids.length > 0 && have === ids.length
    return {
      checked: all,
      some: have > 0,
      name,
      disabled: !all && ticked.size + (ids.length - have) > CAP,
      onChange: () => tickGroup(ids)
    }
  }
  const run = (fn: ((ids: number[]) => unknown) | undefined): void => {
    if (!fn) return
    setError(null)
    void Promise.resolve(fn([...ticked])).catch((e: unknown) => setError(clean(e)))
  }
  const remove = async (): Promise<void> => {
    setError(null)
    try {
      await onDelete([...ticked])
      setConfirming(false)
      setTicked(new Set())
      const d = await window.lc.invoke('graph:chains', undefined)
      if (Array.isArray(d)) setData(d)
    } catch (e) {
      setError(clean(e))
    }
  }

  const ideaRow = (i: ChainIdea, key: string, depth: 2 | 3): JSX.Element => (
    <tr key={key} className={`ct-row ct-idea ct-depth-${depth}${q && hits(i, q) ? ' ct-hit' : ''}`}>
      <td className="ct-tick">{selecting && <Tick {...tickProps([i.id], label(i))} />}</td>
      <td colSpan={3}>
        <button
          type="button"
          className="ct-idea-open"
          aria-current={i.id === activeId}
          onClick={() => onOpenIdea(i.id)}
        >
          {i.name?.trim() && <span className="ct-idea-name">{i.name}</span>}
          <span className="ct-idea-text">
            <MarkdownMath markdown={i.text} inline />
          </span>
        </button>
      </td>
    </tr>
  )

  const total = {
    chains: shown.reduce((n, s) => n + s.chains.length, 0),
    ideas: q
      ? new Set(shown.flatMap((s) => sourceIdeas(s))).size
      : shown.reduce((n, s) => n + s.ideas, 0)
  }
  const aria = (key: SortKey): 'ascending' | 'descending' | 'none' =>
    sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
  const head = (key: SortKey, text: string): JSX.Element => (
    <th scope="col" aria-sort={aria(key)} className={`ct-col-${key}`}>
      <button type="button" className="ct-sort" onClick={() => sortBy(key)}>
        {text}
        <span aria-hidden="true" className="ct-sort-mark">
          {sort.key === key ? (sort.dir === 'asc' ? '↑' : '↓') : ''}
        </span>
      </button>
    </th>
  )

  if (data === null)
    return loadFailed ? (
      <p className="muted chains-view">
        {t('graph.chains.load_failed')}{' '}
        <button type="button" className="btn btn-quiet" onClick={() => setRetries((n) => n + 1)}>
          {t('graph.chains.retry')}
        </button>
      </p>
    ) : (
      <div className="chains-view" />
    )
  if (data.length === 0) return <p className="muted chains-view">{t('graph.chains.empty')}</p>

  return (
    <div className="chains-view">
      <div className="ct-tools">
        <input
          type="search"
          className="graph-search chains-search"
          aria-label={t('graph.chains.search')}
          placeholder={t('graph.chains.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Esc clears the search first; with it empty, Esc goes on to leave the graph.
            if (e.key === 'Escape' && query) {
              e.preventDefault()
              setQuery('')
            }
          }}
        />
        <span className="muted ct-count">
          {t('graph.chains.count', {
            chains: t('graph.chains.chain_count', { count: total.chains }),
            ideas: t('graph.chains.idea_count', { count: total.ideas })
          })}
        </span>
        <button
          type="button"
          className="btn"
          aria-pressed={selecting}
          onClick={() => {
            setSelecting((s) => !s)
            setTicked(new Set())
            setConfirming(false)
            setError(null)
          }}
        >
          {selecting ? t('graph.chains.done') : t('graph.chains.select')}
        </button>
      </div>

      {shown.length === 0 ? (
        <p className="muted">{t('graph.chains.no_match')}</p>
      ) : (
        <table className="ct-table">
          <caption className="visually-hidden">{t('graph.chains.columns')}</caption>
          <thead>
            <tr>
              <th scope="col" className="ct-tick" />
              {head('name', t('graph.chains.name'))}
              {head('ideas', t('graph.chains.ideas'))}
              {head('date', t('graph.chains.date'))}
            </tr>
          </thead>
          <tbody>
            {shown.map((s) => {
              // The one lesson he came for starts open, so toggling it flips that.
              const isOpen = q ? true : open.has(s.key) !== (onlySource === s.key)
              return [
                <tr key={s.key} className="ct-row ct-source">
                  <td className="ct-tick">
                    {selecting && <Tick {...tickProps(sourceIdeas(s), s.label)} />}
                  </td>
                  <th scope="row" className="ct-name">
                    <button
                      type="button"
                      className="ct-expand"
                      aria-expanded={isOpen}
                      onClick={() => toggle(s.key)}
                    >
                      <span aria-hidden="true" className="ct-caret">
                        {isOpen ? '▾' : '▸'}
                      </span>
                      {s.label}
                    </button>
                  </th>
                  <td className="ct-num">{s.ideas}</td>
                  <td className="ct-date">{shortDay(dueDay(s.newest), locale)}</td>
                </tr>,
                ...(isOpen
                  ? [
                      ...s.chains.flatMap((c) => {
                        const ck = `c${c.id}`
                        const chainOpen = open.has(ck) || (!!q && chainHits(c, q))
                        const ideas = chainIdeas(c)
                        const text = `${c.premises.map(label).join(' ∧ ')} ⟹ ${label(c.conclusion)}`
                        return [
                          <tr key={`${s.key}:${ck}`} className="ct-row ct-chain">
                            <td className="ct-tick">
                              {selecting && (
                                <Tick
                                  {...tickProps(
                                    ideas.map((i) => i.id),
                                    text
                                  )}
                                />
                              )}
                            </td>
                            <td className="ct-name">
                              <button
                                type="button"
                                className="ct-expand ct-chain-btn"
                                aria-label={text}
                                aria-expanded={chainOpen}
                                onClick={() => toggle(ck)}
                              >
                                <span aria-hidden="true" className="ct-caret">
                                  {chainOpen ? '▾' : '▸'}
                                </span>
                                <span className="ct-chips">
                                  {c.premises.map((p, n) => (
                                    <span key={p.id} className="ct-chip-group">
                                      {n > 0 && (
                                        <span className="ct-op">{t('graph.chains.and')}</span>
                                      )}
                                      <span
                                        className={`ct-chip${q && hits(p, q) ? ' ct-hit' : ''}`}
                                      >
                                        {label(p)}
                                      </span>
                                    </span>
                                  ))}
                                  <span className="ct-op">{t('graph.chains.gives')}</span>
                                  <span
                                    className={`ct-chip${q && hits(c.conclusion, q) ? ' ct-hit' : ''}`}
                                  >
                                    {label(c.conclusion)}
                                  </span>
                                </span>
                              </button>
                              {c.note && <p className="ct-note muted">{c.note}</p>}
                            </td>
                            <td className="ct-num">{ideas.length}</td>
                            <td />
                          </tr>,
                          ...(chainOpen
                            ? ideas.map((i, n) => ideaRow(i, `${s.key}:${ck}:${n}`, 3))
                            : [])
                        ]
                      }),
                      ...s.alone.map((i) => ideaRow(i, `${s.key}:a${i.id}`, 2))
                    ]
                  : [])
              ]
            })}
          </tbody>
        </table>
      )}

      {selecting && ticked.size > 0 && (
        <div className="ct-bar" role="region" aria-label={t('graph.chains.select')}>
          <span className="ct-bar-count">{t('graph.chains.selected', { count: ticked.size })}</span>
          {confirming ? (
            <>
              <span className="ct-bar-ask">
                {t('graph.chains.delete_confirm', { count: ticked.size })}
              </span>
              <button type="button" className="btn btn-danger" onClick={() => void remove()}>
                {t('graph.chains.yes_delete')}
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>
                {t('graph.chains.keep')}
              </button>
            </>
          ) : (
            <>
              {onPractise && (
                <button type="button" className="btn btn-primary" onClick={() => run(onPractise)}>
                  {t('graph.chains.practise')}
                </button>
              )}
              {onReview && (
                <button type="button" className="btn" onClick={() => run(onReview)}>
                  {t('graph.chains.review')}
                </button>
              )}
              {onFlashcards && (
                <button
                  ref={flashBtn}
                  type="button"
                  className="btn"
                  onClick={() => run(onFlashcards)}
                >
                  {t('graph.chains.flashcards')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => setConfirming(true)}>
                {t('graph.chains.delete')}
              </button>
            </>
          )}
          {error && (
            <p className="error-text ct-bar-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
