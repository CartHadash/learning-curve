import { useCallback, useEffect, useId, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { modelLabel } from '../../../core/ai/model-labels'
import type { ProviderId, ProviderView, TierField } from '../../../core/ai/providers'
import { Popover } from '../components/menu/Popover'
import { SearchList, type ListItem, type SearchListHandle } from '../components/menu/SearchList'
import type { TFunction } from '../../../shared/i18n'
import { SettingRow } from '../settings/SettingRow'

const TIERS: readonly TierField[] = ['quick', 'standard', 'careful']
const USE_DEFAULT = 'use-default'
const TYPE_ID = 'type-id'

/**
 * One tier's model: a button showing the stored model (or, muted, what a blank tier uses) that
 * opens the provider's list in a popover. "Use the default" clears the tier; "Type a model id"
 * swaps the button for a field, saved on Enter or on leaving it, and Esc leaves it unsaved.
 */
export function ModelPicker(props: {
  labelledBy: string
  /** As stored; '' = the default. */
  value: string
  placeholder: string
  /** The fetched list ([] when none). */
  models: readonly string[]
  /** '' = back to the default. A save that answers false failed: a typed id goes back in its field. */
  onCommit: (model: string) => void | Promise<boolean>
}): JSX.Element {
  const { t } = useTranslation()
  const { labelledBy, value, placeholder, models, onCommit } = props
  const uid = useId()
  const textId = `${uid}-text`
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const search = useRef<SearchListHandle>(null)
  const [open, setOpen] = useState(false)
  // The list is named by the row's own title, read when it opens.
  const [label, setLabel] = useState('')
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  // Set once the typed field has been dealt with, so its blur on the way out does nothing.
  const settled = useRef(false)
  // Focus goes back to the button once it is on the page again.
  const refocus = useRef(false)
  // Whether the typed field takes focus when it appears (not when it comes back unasked).
  const focusField = useRef(true)
  const current = value.trim()

  const unique = useMemo(() => [...new Set(models.map((m) => m.trim()).filter(Boolean))], [models])
  const items = useMemo<ListItem[]>(
    () => [
      ...(current ? [{ id: USE_DEFAULT, label: t('settings.ai.use_default') }] : []),
      ...unique.map((m, i) => {
        const note = modelLabel(m)
        return {
          id: `m${i}`,
          label: m,
          ...(note ? { detail: t(`settings.ai.model_labels.${note}`) } : {})
        }
      })
    ],
    [current, unique, t]
  )
  const last = useMemo<ListItem>(() => ({ id: TYPE_ID, label: t('settings.ai.type_model') }), [t])

  useEffect(() => {
    if (typing) {
      if (focusField.current) field.current?.focus()
      focusField.current = true
    } else if (refocus.current) trigger.current?.focus()
    refocus.current = false
  }, [typing])

  const close = useCallback(() => setOpen(false), [])

  const pick = (id: string): void => {
    setOpen(false)
    if (id === TYPE_ID) {
      settled.current = false
      setDraft(value)
      setTyping(true)
      return
    }
    trigger.current?.focus()
    const next = id === USE_DEFAULT ? '' : (unique[Number(id.slice(1))] ?? '')
    if (next !== current) onCommit(next)
  }

  const finish = (save: boolean, focusButton: boolean): void => {
    if (settled.current) return
    settled.current = true
    setTyping(false)
    refocus.current = focusButton
    const v = draft.trim()
    if (!save || v === current) return
    // A save that fails keeps what he typed: the field comes back with it, beside the failure.
    void Promise.resolve(onCommit(v)).then((ok) => {
      if (ok !== false) return
      settled.current = false
      focusField.current = focusButton
      setDraft(v)
      setTyping(true)
    })
  }

  if (typing)
    return (
      <input
        ref={field}
        type="text"
        className="ai-input ai-model-input"
        autoComplete="off"
        spellCheck={false}
        aria-labelledby={labelledBy}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true, false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            finish(true, true)
          } else if (e.key === 'Escape') {
            // Esc here only leaves the field; it must not also close what is around it.
            e.preventDefault()
            e.stopPropagation()
            finish(false, true)
          }
        }}
      />
    )

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="ai-model-trigger"
        aria-expanded={open}
        aria-labelledby={`${labelledBy} ${textId}`}
        onClick={() => {
          setLabel(document.getElementById(labelledBy)?.textContent ?? '')
          setOpen((o) => !o)
        }}
      >
        <span id={textId} className={current ? 'ai-model-value' : 'ai-model-value ai-model-muted'}>
          {current || placeholder}
        </span>
        <span className="ai-model-chevron" aria-hidden />
      </button>
      <Popover
        anchor={trigger}
        open={open}
        prefer="below"
        onClose={close}
        onPlaced={() => search.current?.focus()}
        label={label}
        className="ai-model-popover"
      >
        <SearchList
          ref={search}
          label={label}
          items={items}
          last={last}
          searchLabel={t('settings.ai.search_models')}
          emptyText={t('settings.ai.no_models')}
          onPick={pick}
        />
      </Popover>
    </>
  )
}

/** What a blank tier's button says: the model it uses (ruling F5), else what it falls back to. */
function placeholderFor(
  id: ProviderId,
  tier: TierField,
  defaults: ProviderView['defaults'],
  t: TFunction
): string {
  const model = defaults[tier].trim()
  const note = modelLabel(model)
  if (model)
    return note
      ? `${t('settings.ai.default_model', { model })} (${t(`settings.ai.model_labels.${note}`)})`
      : t('settings.ai.default_model', { model })
  // ChatGPT's blank tiers, with no Standard stored for them to follow, use his plan's own model.
  if (id === 'chatgpt-sub') return t('settings.ai.default_plan')
  return tier === 'standard' ? t('settings.ai.choose_model') : t('settings.ai.default_same')
}

/** A provider's three tiers, each a setting row with its ModelPicker. */
export function TierPickers(props: {
  id: ProviderId
  pv: ProviderView
  models: readonly string[]
  onCommit: (tier: TierField, model: string) => void | Promise<boolean>
}): JSX.Element {
  const { t } = useTranslation()
  const { id, pv, models, onCommit } = props
  return (
    <>
      {TIERS.map((tier) => (
        <SettingRow
          key={tier}
          title={t(`settings.ai.tiers.${tier}`)}
          description={t(`settings.ai.tier_notes.${tier}`)}
        >
          {(labelId) => (
            <ModelPicker
              labelledBy={labelId}
              value={pv.models[tier]}
              placeholder={placeholderFor(id, tier, pv.defaults, t)}
              models={models}
              onCommit={(m) => onCommit(tier, m)}
            />
          )}
        </SettingRow>
      ))}
    </>
  )
}
