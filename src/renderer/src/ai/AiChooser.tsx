import { useCallback, useEffect, useId, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { ADD_ORDER, CATALOGUE, type AiView, type ProviderId } from '../../../core/ai/providers'
import type { ClaudeStatus } from '../../../core/types'
import type { SignInState } from '../../../core/setup/sign-in-plan'
import { SIGN_IN_EVENT } from '../../../shared/ipc'
import type { TFunction } from '../../../shared/i18n'
import { Popover } from '../components/menu/Popover'
import { SearchList, type ListItem, type SearchListHandle } from '../components/menu/SearchList'
import { clean } from '../subjects/errors'
import { activeCanTeach } from './AiContext'
import { providerName, providerShort } from './names'
import { ProviderCard } from './ProviderCard'
import { SubscriptionCard } from './SubscriptionCard'
import './ai.css'

const SUBSCRIPTIONS = ['claude-sub', 'chatgpt-sub'] as const
/**
 * Gemini sits beside the two subscriptions so it is easy to find (his call, 2026-12-20), though it
 * runs on a key: Google's terms don't let other apps use a Gemini or school subscription.
 */
const BESIDE_SUBS: ProviderId = 'gemini'

/** What the provider in use costs him, in one line. */
function costLine(id: ProviderId, t: TFunction): string {
  switch (CATALOGUE[id].billing) {
    case 'subscription':
      return t('settings.ai.cost.subscription', {
        plan: id === 'chatgpt-sub' ? 'ChatGPT' : 'Claude'
      })
    case 'tokens':
      // Claude with a key is billed by the company, so the line names Anthropic (a brand, as data).
      return t('settings.ai.cost.tokens', {
        provider: id === 'claude-key' ? 'Anthropic' : providerShort(id, t)
      })
    case 'free':
      return t('settings.ai.cost.free')
    case 'unknown':
      return t('settings.ai.cost.unknown')
  }
}

/**
 * Settings › AI model: which AI teaches him. Top to bottom: the one in use and what it costs, the
 * two subscriptions, the providers he added (one card open at a time), and Add a provider. Every
 * card has "Use this one", one radio group across the page. A choice that isn't ready yet (no key,
 * no Standard model) waits, and the one in use keeps teaching until it is; if that one can't teach
 * either (Claude not installed or signed in), the page says plainly that nothing can yet.
 */
export function AiChooser(props: {
  exclude?: readonly ProviderId[]
  claudeStatus?: boolean
  onView?: (v: AiView) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  const { exclude, claudeStatus, onView } = props
  const [view, setView] = useState<AiView | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Claude Code's status, asked only while a Claude in use stands in for a choice not ready yet.
  const [claude, setClaude] = useState<ClaudeStatus | null>(null)
  // The open card: undefined until the first view sets it (the chosen one, when he added it).
  const [open, setOpen] = useState<ProviderId | null | undefined>(undefined)
  const [adding, setAdding] = useState(false)
  // The card whose header takes focus once it is on the page (the one just added).
  const [focusOn, setFocusOn] = useState<ProviderId | 'add' | null>(null)
  const headers = useRef(new Map<ProviderId, HTMLButtonElement>())
  const addRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<SearchListHandle>(null)
  const id = useId()
  const group = `${id}-provider`
  const inUseTitle = `${id}-in-use`
  const subsTitle = `${id}-subs`
  const ownTitle = `${id}-own`

  // The latest onView, so a parent passing a new function each render doesn't reload the view.
  const onViewRef = useRef(onView)
  useEffect(() => {
    onViewRef.current = onView
  })

  const show = useCallback((v: AiView) => {
    setView(v)
    // A main that doesn't know the channel answers nothing: then there is nothing to open.
    setOpen((o) => (o === undefined && v ? (v.added.includes(v.chosen) ? v.chosen : null) : o))
    onViewRef.current?.(v)
  }, [])

  useEffect(() => {
    const load = (): void => {
      void window.lc.invoke('ai:get', undefined).then(show, (e: unknown) => setError(clean(e)))
    }
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'ai') load()
    })
  }, [show])

  const standIn = !!view && view.chosen !== view.active && CATALOGUE[view.active].kind === 'sdk'
  useEffect(() => {
    if (!standIn) return
    let live = true
    const load = (): void =>
      void Promise.resolve(window.lc.invoke('claude:status', undefined)).then(
        (r) => live && setClaude(r?.status ?? null),
        () => live && setClaude(null)
      )
    load()
    const offTurn = window.lc.on('turn:update', (u) => {
      if (u.kind === 'claude') load()
    })
    const offSignIn = window.lc.on(SIGN_IN_EVENT, (s: SignInState) => {
      if (s.step !== 'waiting') load()
    })
    return () => {
      live = false
      offTurn()
      offSignIn()
    }
  }, [standIn])

  useEffect(() => {
    if (!focusOn) return
    const el = focusOn === 'add' ? addRef.current : headers.current.get(focusOn)
    if (!el) return
    el.focus()
    setFocusOn(null)
  }, [focusOn, view])

  const addable = useMemo<ListItem[]>(
    () =>
      view
        ? ADD_ORDER.filter(
            (p) => p !== BESIDE_SUBS && !view.added.includes(p) && !exclude?.includes(p)
          ).map((p) => ({
            id: p,
            label: providerName(p, t),
            detail: CATALOGUE[p].keyEnv ?? undefined
          }))
        : [],
    [view, exclude, t]
  )
  const closeAdd = useCallback(() => setAdding(false), [])
  const setHeader = useCallback((p: ProviderId, el: HTMLButtonElement | null) => {
    if (el) headers.current.set(p, el)
    else headers.current.delete(p)
  }, [])

  if (!view)
    return error ? (
      <p className="error-text" role="alert">
        {error}
      </p>
    ) : null

  const add = (pick: string): void => {
    const provider = pick as ProviderId
    setAdding(false)
    setError(null)
    window.lc.invoke('ai:add', { provider }).then(
      (v) => {
        show(v)
        setOpen(provider)
        setFocusOn(provider)
      },
      (e: unknown) => {
        setError(clean(e))
        addRef.current?.focus()
      }
    )
  }

  const subs = SUBSCRIPTIONS.filter((p) => !exclude?.includes(p))
  const gemini = !exclude?.includes(BESIDE_SUBS)
  const own = view.added.filter((p) => p !== BESIDE_SUBS && !exclude?.includes(p))
  const providerCard = (p: ProviderId): JSX.Element => (
    <ProviderCard
      key={p}
      id={p}
      view={view}
      open={open === p}
      onToggle={() => setOpen((o) => (o === p ? null : p))}
      onView={show}
      group={group}
      onRemoved={() => setFocusOn('add')}
      headerRef={(el) => setHeader(p, el)}
    />
  )
  const missing = view.providers[view.chosen].missing[0]
  // He chose an AI that isn't ready, and the one standing in can't teach either.
  const nothing = view.chosen !== view.active && !activeCanTeach(view, standIn ? claude : null)

  return (
    <div className="ai-chooser">
      <p className="setting-intro">{t('settings.ai.intro')}</p>

      <section className="ai-now" aria-labelledby={inUseTitle}>
        <h2 id={inUseTitle} className="ai-now-label">
          {t('settings.ai.in_use')}
        </h2>
        <p className="ai-now-name">
          {nothing ? t('settings.ai.none_in_use') : providerName(view.active, t)}
        </p>
        {!nothing && <p className="ai-now-cost">{costLine(view.active, t)}</p>}
        {/* Always in the page, so a screen reader announces the line when it appears. */}
        <div className="ai-status" role="status">
          {view.chosen !== view.active && (
            <p className="ai-waiting">
              {missing && <span>{t(`settings.ai.missing.${missing}`)} </span>}
              <span>
                {nothing
                  ? t('settings.ai.until_none')
                  : t('settings.ai.until', { active: providerShort(view.active, t) })}
              </span>
            </p>
          )}
        </div>
      </section>

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {(subs.length > 0 || gemini) && (
        <section className="ai-group" aria-labelledby={subsTitle}>
          <h2 id={subsTitle} className="ai-group-title">
            {t('settings.ai.subscriptions')}
          </h2>
          <div className="ai-cards">
            {subs.map((p) => (
              <SubscriptionCard
                key={p}
                id={p}
                view={view}
                onView={show}
                group={group}
                claudeStatus={claudeStatus}
              />
            ))}
            {gemini &&
              (view.added.includes(BESIDE_SUBS) ? (
                providerCard(BESIDE_SUBS)
              ) : (
                <article className="ai-card ai-sub" aria-labelledby={`${id}-gemini`}>
                  <div className="ai-card-head">
                    <div className="ai-card-title">
                      <span id={`${id}-gemini`} className="ai-card-name">
                        {providerName(BESIDE_SUBS, t)}
                      </span>
                    </div>
                  </div>
                  <div className="ai-card-body ai-sub-body">
                    <p className="ai-card-note">{t('settings.ai.gemini_offer.note')}</p>
                    <div className="ai-actions">
                      <button
                        type="button"
                        className="btn btn-quiet"
                        onClick={() => add(BESIDE_SUBS)}
                      >
                        {t('settings.ai.gemini_offer.set_up')}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
          </div>
        </section>
      )}

      <section className="ai-group" aria-labelledby={ownTitle}>
        <h2 id={ownTitle} className="ai-group-title">
          {t('settings.ai.your_providers')}
        </h2>
        {own.length > 0 ? (
          <div className="ai-cards">{own.map(providerCard)}</div>
        ) : (
          <p className="ai-none">{t('settings.ai.none_added')}</p>
        )}
        {addable.length > 0 && (
          <div className="ai-add">
            <button
              ref={addRef}
              type="button"
              className="btn btn-quiet ai-add-button"
              aria-expanded={adding}
              onClick={() => setAdding((a) => !a)}
            >
              <span className="ai-add-plus" aria-hidden />
              {t('settings.ai.add')}
            </button>
            <Popover
              anchor={addRef}
              open={adding}
              prefer="below"
              onClose={closeAdd}
              onPlaced={() => searchRef.current?.focus()}
              label={t('settings.ai.add')}
              className="ai-add-popover"
            >
              <SearchList
                ref={searchRef}
                label={t('settings.ai.add')}
                items={addable}
                searchLabel={t('settings.ai.add_search')}
                emptyText={t('settings.ai.add_empty')}
                onPick={add}
              />
            </Popover>
          </div>
        )}
      </section>
    </div>
  )
}
