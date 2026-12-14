import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CATALOGUE,
  LM_STUDIO_ADDRESS,
  normalizeAddress,
  OLLAMA_ADDRESS,
  type AiView,
  type ModelCheck,
  type ProviderId,
  untouched
} from '../../../core/ai/providers'
import { SettingRow } from '../settings/SettingRow'
import { clean } from '../subjects/errors'
import { TierPickers } from './ModelPicker'
import { providerName } from './names'
import { UseThis } from './SubscriptionCard'

type Field = 'key' | 'address' | 'choose' | 'forget' | 'models'

/**
 * A text field's own copy of a saved value while he edits it: it follows the saved value whenever
 * that changes (a new view arrived), and otherwise keeps what he typed.
 */
function useDraft(value: string): [string, (v: string) => void] {
  const [draft, setDraft] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setDraft(value)
  }
  return [draft, setDraft]
}

/**
 * One provider he added, as a card: a header button with its name, "In use" and the key's state,
 * which opens the card; "Use this one" beside it. Open, it holds the key (never shown again once
 * saved), the address when he may change it, the three models (picked from the list the service
 * gives, which it asks for on opening and on Refresh), and Remove provider.
 */
export function ProviderCard(props: {
  id: ProviderId
  view: AiView
  open: boolean
  onToggle: () => void
  onView: (v: AiView) => void
  /** The name every "Use this one" on the page shares, so they make one radio group. */
  group: string
  headerRef?: (el: HTMLButtonElement | null) => void
  /** After Remove provider succeeds (the card is about to go): where focus should land. */
  onRemoved?: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const { id, view, open, onToggle, onView, group, headerRef, onRemoved } = props
  const preset = CATALOGUE[id]
  const pv = view.providers[id]
  const name = providerName(id, t)
  const inUse = view.active === id

  const uid = useId()
  const nameId = `${uid}-name`
  const inUseId = `${uid}-in-use`
  const keyLineId = `${uid}-key-line`
  const useTextId = `${uid}-use`
  const bodyId = `${uid}-body`
  const confirmId = `${uid}-confirm`
  const inUseNoteId = `${uid}-in-use-note`

  // The typed key lives here only until Save succeeds. A refused key stays, so he can correct it.
  const [key, setKey] = useState('')
  const [savingKey, setSavingKey] = useState(false)
  // How many saves are on their way: the buttons wait until the last one has answered.
  const [pending, setPending] = useState(0)
  const busy = pending > 0
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const address = useDraft(pv.address ?? '')
  const [confirming, setConfirming] = useState(false)
  const forgetRef = useRef<HTMLButtonElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  // Where focus goes after the question appears or goes: Keep, or back to Remove provider.
  const focusNext = useRef<'keep' | 'forget' | null>(null)

  // The service's own model list: asked for when the card opens and on Refresh, never without a
  // key it requires. It answers for one address, so a new saved address forgets it.
  const k = pv.key
  const needsKey = preset.key === 'required' && (!k?.saved || k.unreadable)
  const [check, setCheck] = useState<ModelCheck | 'loading' | null>(null)
  // The ask on its way: a fresh object each time, with the address to ask at (editable ones).
  const [ask, setAsk] = useState<{ at?: string } | null>(null)
  // Whether an ask was for this saved address, both read the way main stores an address.
  const askedAt = (a: { at?: string } | null, saved: string | null): boolean => {
    if (a?.at === undefined) return true
    const plain = (v: string): string => {
      const n = normalizeAddress(id, v)
      return n.ok ? n.address : v.trim()
    }
    return plain(a.at) === plain(saved ?? '')
  }
  const askFor = (at: string | undefined): void => {
    setAsk(preset.addressEditable ? { at } : {})
    setCheck('loading')
  }
  // Opening the card, or a required key arriving while it is open, asks (adjusted while rendering).
  // Only an OpenAI-style service has a list to ask for; Claude with a key has none.
  const wanted = open && !needsKey && preset.kind === 'compatible'
  const [wasWanted, setWasWanted] = useState(false)
  if (wanted !== wasWanted) {
    setWasWanted(wanted)
    if (wanted) askFor(pv.address ?? '')
  }
  const [checkedFor, setCheckedFor] = useState(pv.address)
  if (checkedFor !== pv.address) {
    setCheckedFor(pv.address)
    // A list answers for one address. One still on its way stays only if it asked at the address
    // now saved (Refresh right after typing, which saves on blur); any other is dropped unheard.
    if (check !== 'loading' || !askedAt(ask, pv.address)) {
      setAsk(null)
      setCheck(null)
    }
  }

  useEffect(() => {
    if (!ask) return
    let current = true
    const req = ask.at === undefined ? { provider: id } : { provider: id, address: ask.at }
    window.lc.invoke('ai:check', req).then(
      (r) => {
        // A main that doesn't know the channel answers nothing: then there is nothing to say.
        if (current) setCheck(r && typeof r === 'object' && typeof r.ok === 'boolean' ? r : null)
      },
      (e: unknown) => {
        if (current) setCheck({ ok: false, message: clean(e) })
      }
    )
    // A newer ask (or the card going) makes this one's answer stale.
    return () => {
      current = false
    }
  }, [ask, id])

  const refresh = (): void => {
    if (check !== 'loading' && !needsKey) askFor(address[0].trim())
  }

  const found = !needsKey && check && check !== 'loading' && check.ok ? check.models : []

  useEffect(() => {
    const to = focusNext.current
    focusNext.current = null
    if (to === 'keep') keepRef.current?.focus()
    if (to === 'forget') forgetRef.current?.focus()
  }, [confirming])

  const run = (field: Field, p: Promise<AiView>): Promise<boolean> => {
    setPending((n) => n + 1)
    setErrors((e) => ({ ...e, [field]: undefined }))
    return p
      .then(
        (v) => {
          onView(v)
          return true
        },
        (e: unknown) => {
          setErrors((x) => ({ ...x, [field]: clean(e) }))
          return false
        }
      )
      .finally(() => setPending((n) => n - 1))
  }

  const saveKey = (): void => {
    if (savingKey) return
    setSavingKey(true)
    void run('key', window.lc.invoke('ai:save-key', { provider: id, key: key.trim() })).then(
      (ok) => {
        if (ok) setKey('')
        setSavingKey(false)
      }
    )
  }

  const saveAddress = (a: string): void => {
    address[1](a)
    void run('address', window.lc.invoke('ai:set', { provider: id, address: a }))
  }

  const alert = (field: Field): JSX.Element | null =>
    errors[field] ? (
      <p className="error-text ai-alert" role="alert">
        {errors[field]}
      </p>
    ) : null

  // The header agrees with the open card: a stored key that can't be read is said so, not "none".
  const keyLine = !k
    ? null
    : k.unreadable
      ? t('settings.ai.key_status_unreadable')
      : k.saved
        ? k.hint
          ? t('settings.ai.key_status', { hint: k.hint })
          : t('settings.ai.key_status_plain')
        : t('settings.ai.key_status_none')
  const describedBy = [inUse && inUseId, keyLine && keyLineId].filter(Boolean).join(' ')

  const note =
    id === 'claude-key'
      ? t('settings.ai.claude_key_note')
      : id === 'local'
        ? t('settings.ai.local_note')
        : null

  return (
    <article
      className="ai-card ai-provider"
      aria-labelledby={nameId}
      data-open={open}
      data-chosen={view.chosen === id}
    >
      <div className="ai-card-head">
        <button
          ref={headerRef}
          type="button"
          className="ai-card-toggle"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          aria-labelledby={nameId}
          aria-describedby={describedBy || undefined}
          onClick={onToggle}
        >
          <span className="ai-card-title">
            <span className="ai-card-title-line">
              <span id={nameId} className="ai-card-name">
                {name}
              </span>
              {inUse && (
                <span id={inUseId} className="ai-in-use">
                  {t('settings.ai.in_use')}
                </span>
              )}
            </span>
            {keyLine && (
              <span id={keyLineId} className="ai-card-line">
                {keyLine}
              </span>
            )}
          </span>
          <span className="ai-card-chevron" data-open={open ? '' : undefined} aria-hidden />
        </button>
        <UseThis
          group={group}
          checked={view.chosen === id}
          labelledBy={`${useTextId} ${nameId}`}
          textId={useTextId}
          onChoose={() => void run('choose', window.lc.invoke('ai:choose', { provider: id }))}
        />
      </div>
      {alert('choose')}

      {open && (
        <div id={bodyId} className="ai-card-body">
          {note && <p className="ai-card-note">{note}</p>}

          <div className="setting-rows ai-form">
            {preset.key !== 'none' && (
              <>
                <SettingRow
                  title={t('settings.ai.key')}
                  description={
                    <>
                      {/* The header shows the key's state; this says it aloud when it changes. */}
                      <span className="visually-hidden" role="status">
                        {k?.saved && !k.unreadable ? keyLine : ''}
                      </span>
                      {k?.unreadable && (
                        <span className="ai-warn">{t('settings.ai.key_unreadable')}</span>
                      )}
                      {!view.keychain && (
                        <span className="ai-warn">{t('settings.ai.no_keychain')}</span>
                      )}
                      <span>{t('settings.ai.key_note')}</span>
                      {preset.key === 'optional' && <span>{t('settings.ai.key_optional')}</span>}
                    </>
                  }
                >
                  {(labelId) => (
                    <>
                      <input
                        type="password"
                        className="ai-input ai-wide-input"
                        autoComplete="off"
                        spellCheck={false}
                        aria-labelledby={labelId}
                        disabled={!view.keychain || savingKey}
                        value={key}
                        onChange={(e) => setKey(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && key.trim()) saveKey()
                        }}
                      />
                      <button
                        className="btn btn-quiet"
                        disabled={busy || savingKey || !view.keychain || !key.trim()}
                        onClick={saveKey}
                      >
                        {t('settings.ai.save')}
                      </button>
                      {k?.saved && (
                        <button
                          className="btn btn-quiet"
                          disabled={busy}
                          onClick={() =>
                            void run('key', window.lc.invoke('ai:remove-key', { provider: id }))
                          }
                        >
                          {t('settings.ai.remove_key')}
                        </button>
                      )}
                      {/* With the key's controls, not in the row's description the field reads. */}
                      {preset.keyUrl && (
                        <button
                          type="button"
                          className="ai-text-button"
                          onClick={() =>
                            void window.lc
                              .invoke('ai:open-key-page', { provider: id })
                              .catch(() => undefined)
                          }
                        >
                          {t('settings.ai.get_key')}
                        </button>
                      )}
                    </>
                  )}
                </SettingRow>
                {alert('key')}
              </>
            )}

            {preset.kind === 'compatible' && preset.addressEditable && (
              <>
                <SettingRow
                  title={t('settings.ai.address')}
                  description={id === 'qwen' ? t('settings.ai.qwen_note') : undefined}
                >
                  {(labelId) => (
                    <>
                      <input
                        type="text"
                        className="ai-input ai-wide-input"
                        autoComplete="off"
                        spellCheck={false}
                        aria-labelledby={labelId}
                        value={address[0]}
                        onChange={(e) => address[1](e.target.value)}
                        onBlur={() => {
                          const v = address[0].trim()
                          address[1](v)
                          if (v !== (pv.address ?? '')) saveAddress(v)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur()
                        }}
                      />
                      {id === 'local' && (
                        <>
                          <button
                            className="btn btn-quiet"
                            disabled={busy}
                            onClick={() => saveAddress(OLLAMA_ADDRESS)}
                          >
                            {t('settings.ai.ollama')}
                          </button>
                          <button
                            className="btn btn-quiet"
                            disabled={busy}
                            onClick={() => saveAddress(LM_STUDIO_ADDRESS)}
                          >
                            {t('settings.ai.lm_studio')}
                          </button>
                        </>
                      )}
                    </>
                  )}
                </SettingRow>
                {alert('address')}
              </>
            )}

            {preset.kind === 'compatible' && (
              <>
                <div className="ai-models-bar">
                  <p className="ai-models-line" role="status">
                    {needsKey
                      ? t('settings.ai.models_need_key')
                      : check === 'loading'
                        ? t('settings.ai.loading_models')
                        : check?.ok
                          ? t('settings.ai.connected', { count: check.models.length })
                          : ''}
                  </p>
                  {/* aria-disabled, not disabled, so focus stays on it while the list loads. */}
                  <button
                    type="button"
                    className="btn btn-quiet"
                    disabled={needsKey}
                    aria-disabled={check === 'loading' || undefined}
                    onClick={refresh}
                  >
                    {t('settings.ai.refresh')}
                  </button>
                </div>
                {!needsKey && check && check !== 'loading' && !check.ok && (
                  <p className="error-text ai-alert ai-models-alert" role="alert">
                    {check.message}
                  </p>
                )}
                <TierPickers
                  id={id}
                  pv={pv}
                  models={found}
                  onCommit={(tier, model) =>
                    run(
                      'models',
                      window.lc.invoke('ai:set', { provider: id, models: { [tier]: model } })
                    )
                  }
                />
                {alert('models')}
              </>
            )}
          </div>

          <div className="ai-forget">
            {confirming ? (
              <div className="ai-forget-ask" role="group" aria-labelledby={confirmId}>
                <p id={confirmId} className="ai-forget-question">
                  {t('settings.ai.forget_confirm', { provider: name })}
                </p>
                <div className="ai-actions">
                  <button
                    className="btn btn-danger"
                    disabled={busy}
                    onClick={() => {
                      void run('forget', window.lc.invoke('ai:remove', { provider: id })).then(
                        (ok) => {
                          if (ok) onRemoved?.()
                          else setConfirming(false)
                        }
                      )
                    }}
                  >
                    {t('settings.ai.forget_yes')}
                  </button>
                  <button
                    ref={keepRef}
                    className="btn btn-quiet"
                    onClick={() => {
                      focusNext.current = 'forget'
                      setConfirming(false)
                    }}
                  >
                    {t('settings.ai.forget_no')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  ref={forgetRef}
                  className="btn btn-quiet"
                  disabled={inUse || busy}
                  aria-describedby={inUse ? inUseNoteId : undefined}
                  onClick={() => {
                    // Nothing he filled in would be lost, so there's nothing to ask (his call).
                    if (untouched(id, pv)) {
                      void run('forget', window.lc.invoke('ai:remove', { provider: id })).then(
                        (ok) => {
                          if (ok) onRemoved?.()
                        }
                      )
                      return
                    }
                    focusNext.current = 'keep'
                    setConfirming(true)
                  }}
                >
                  {t('settings.ai.forget')}
                </button>
                {inUse && (
                  <p id={inUseNoteId} className="ai-forget-note">
                    {t('settings.ai.forget_in_use')}
                  </p>
                )}
              </>
            )}
            {alert('forget')}
          </div>
        </div>
      )}
    </article>
  )
}
