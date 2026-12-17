// Which AI provider the app talks to, and the rules for when it is ready.
import type { ModelId } from '../lesson/lesson-options'
import {
  ADD_ORDER,
  CATALOGUE,
  isProviderId,
  type ProviderId,
  type TierField,
  type TierModels
} from './catalogue'

export {
  CATALOGUE,
  ADD_ORDER,
  PROVIDER_IDS,
  isProviderId,
  localeId,
  type CatalogueEntry,
  type ProviderId,
  type TierField,
  type TierModels
} from './catalogue'

export const TIER_FIELD: Record<ModelId, TierField> = {
  haiku: 'quick',
  sonnet: 'standard',
  opus: 'careful'
}

export const OLLAMA_ADDRESS = 'http://localhost:11434/v1'
export const LM_STUDIO_ADDRESS = 'http://localhost:1234/v1'

export interface AiConfig {
  active: ProviderId
  chosen: ProviderId
  /** The providers he set up, in the order he added them; never a subscription. */
  added: ProviderId[]
  providers: Partial<Record<ProviderId, { address?: string; models?: Partial<TierModels> }>>
}

export const DEFAULT_AI: AiConfig = {
  active: 'claude-sub',
  chosen: 'claude-sub',
  added: [],
  providers: {}
}

const TIERS: readonly TierField[] = ['quick', 'standard', 'careful']

const isSubscription = (id: ProviderId): boolean => CATALOGUE[id].group === 'subscription'

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** `added` with each of `ids` appended unless it is there already or a subscription. */
export function withAdded(added: readonly ProviderId[], ...ids: ProviderId[]): ProviderId[] {
  const out: ProviderId[] = []
  for (const id of [...added, ...ids]) {
    if (!isSubscription(id) && !out.includes(id)) out.push(id)
  }
  return out
}

/**
 * What a setting saved before `added` existed (Build 4) had set up: every provider with settings,
 * a stored key or the choice, in catalogue order.
 */
export function deriveAdded(
  cfg: Omit<AiConfig, 'added'>,
  hasKey: (id: ProviderId) => boolean
): ProviderId[] {
  return ADD_ORDER.filter(
    (id) => cfg.providers[id] !== undefined || hasKey(id) || id === cfg.active || id === cfg.chosen
  )
}

function parseEntry(v: unknown): { address?: string; models?: Partial<TierModels> } | null {
  if (!isRecord(v)) return null
  const entry: { address?: string; models?: Partial<TierModels> } = {}
  if (typeof v.address === 'string') entry.address = v.address
  if (isRecord(v.models)) {
    const models: Partial<TierModels> = {}
    for (const tier of TIERS) {
      const m = v.models[tier]
      if (typeof m === 'string') models[tier] = m
    }
    entry.models = models
  }
  return entry
}

/**
 * The saved `ai` setting, read field by field so one stale id never costs him the rest: unknown
 * ids are dropped, an unknown `active`/`chosen` is the Claude subscription. `hasKey` says whether
 * a key slot is stored, for deriving `added` when the setting predates it.
 */
export function parseAiConfig(
  text: string | null,
  hasKey: (id: ProviderId) => boolean = () => false
): AiConfig {
  if (text === null) return DEFAULT_AI
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return DEFAULT_AI
  }
  if (!isRecord(json)) return DEFAULT_AI
  const active = isProviderId(json.active) ? json.active : 'claude-sub'
  const chosen = isProviderId(json.chosen) ? json.chosen : 'claude-sub'
  const providers: AiConfig['providers'] = {}
  if (isRecord(json.providers)) {
    for (const [id, value] of Object.entries(json.providers)) {
      const entry = isProviderId(id) ? parseEntry(value) : null
      if (entry) providers[id as ProviderId] = entry
    }
  }
  const added = Array.isArray(json.added)
    ? json.added.filter(isProviderId)
    : deriveAdded({ active, chosen, providers }, hasKey)
  return { active, chosen, added: withAdded(added, active, chosen), providers }
}

const clean = (v: string | undefined): string => v?.trim() ?? ''

/**
 * What a blank tier uses. Standard: the catalogue's. Quick and Most careful: the catalogue's own
 * tier, else the stored Standard, else the catalogue's Standard.
 */
export function tierDefaults(
  id: ProviderId,
  stored: Partial<TierModels>,
  /** Fills a tier the catalogue leaves blank (ChatGPT: the models its sign-in lists). */
  fallback?: TierModels
): TierModels {
  const c = CATALOGUE[id].defaults
  const d = fallback
    ? {
        quick: c.quick || fallback.quick,
        standard: c.standard || fallback.standard,
        careful: c.careful || fallback.careful
      }
    : c
  const standard = clean(stored.standard) || d.standard
  return { quick: d.quick || standard, standard: d.standard, careful: d.careful || standard }
}

/** The model each tier runs: the stored one, else its default. */
export function effectiveModels(
  id: ProviderId,
  stored: Partial<TierModels>,
  fallback?: TierModels
): TierModels {
  const d = tierDefaults(id, stored, fallback)
  return {
    quick: clean(stored.quick) || d.quick,
    standard: clean(stored.standard) || d.standard,
    careful: clean(stored.careful) || d.careful
  }
}

export interface ProviderFields {
  address: string | null
  /** As stored; '' where the tier is blank. */
  models: TierModels
  /** What each blank tier uses. */
  defaults: TierModels
  /** What each tier runs. */
  effective: TierModels
}

export function providerFields(
  cfg: AiConfig,
  id: ProviderId,
  fallback?: TierModels
): ProviderFields {
  const preset = CATALOGUE[id]
  const stored = cfg.providers[id]
  // A stored address for a provider bound to one host is used only while it is still on it.
  const own =
    stored?.address !== undefined &&
    (!preset.addressHost || normalizeAddress(id, stored.address).ok)
      ? stored.address
      : undefined
  const address =
    preset.kind !== 'compatible'
      ? null
      : preset.addressEditable
        ? (own ?? preset.address ?? '')
        : (preset.address ?? '')
  const m = stored?.models ?? {}
  return {
    address,
    models: { quick: m.quick ?? '', standard: m.standard ?? '', careful: m.careful ?? '' },
    defaults: tierDefaults(id, m, fallback),
    effective: effectiveModels(id, m, fallback)
  }
}

export type Missing = 'key' | 'standard' | 'address' | 'connect'

export function missingFor(
  id: ProviderId,
  fields: Pick<ProviderFields, 'address' | 'effective'>,
  has: { key: boolean; connected: boolean }
): Missing[] {
  const preset = CATALOGUE[id]
  const out: Missing[] = []
  if (preset.key === 'required' && !has.key) out.push('key')
  if (preset.kind === 'codex' && !has.connected) out.push('connect')
  if (preset.kind === 'compatible') {
    if (!fields.address?.trim()) out.push('address')
    if (!fields.effective.standard) out.push('standard')
  }
  return out
}

export function choose(
  cfg: AiConfig,
  id: ProviderId,
  ready: (id: ProviderId) => boolean
): AiConfig {
  return { ...cfg, chosen: id, active: ready(id) ? id : cfg.active }
}

export function settle(cfg: AiConfig, ready: (id: ProviderId) => boolean): AiConfig {
  if (cfg.chosen !== cfg.active && ready(cfg.chosen)) return { ...cfg, active: cfg.chosen }
  return cfg
}

export function modelFor(models: TierModels, tier: string): string {
  if (tier === 'haiku') return models.quick || models.standard
  if (tier === 'opus') return models.careful || models.standard
  return models.standard
}

/** The models the lesson menu names, or null while Claude teaches (or nothing is known yet). */
export function menuModels(
  view: {
    active: ProviderId
    providers: Record<ProviderId, { models: TierModels; defaults: TierModels }>
  } | null
): TierModels | null {
  if (!view || CATALOGUE[view.active].kind === 'sdk') return null
  const { models, defaults } = view.providers[view.active]
  return {
    quick: models.quick.trim() || defaults.quick,
    standard: models.standard.trim() || defaults.standard,
    careful: models.careful.trim() || defaults.careful
  }
}

export type AddressProblem = 'invalid' | 'insecure' | 'foreign'

export function normalizeAddress(
  id: ProviderId,
  raw: string
): { ok: true; address: string } | { ok: false; problem: AddressProblem } {
  const address = raw.trim().replace(/\/+$/, '')
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return { ok: false, problem: 'invalid' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return { ok: false, problem: 'invalid' }
  if (url.username || url.password) return { ok: false, problem: 'invalid' }
  const host = CATALOGUE[id].addressHost
  if (host) {
    if (url.protocol === 'http:') return { ok: false, problem: 'insecure' }
    const name = url.hostname.toLowerCase()
    if (name !== host.replace(/^\./, '') && !name.endsWith(host))
      return { ok: false, problem: 'foreign' }
  }
  if (id === 'custom' && url.protocol === 'http:') {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      return { ok: false, problem: 'insecure' }
    }
  }
  return { ok: true, address }
}

export function keyProblem(raw: string): 'empty' | 'spaces' | 'too-long' | null {
  const v = raw.trim()
  if (!v) return 'empty'
  if (/\s/.test(v)) return 'spaces'
  if (v.length > 512) return 'too-long'
  return null
}

export const keyHint = (key: string): string | null => (key.length >= 12 ? key.slice(-4) : null)

export interface KeyStatus {
  saved: boolean
  /** The last four characters, when the key is long enough to show them safely. */
  hint: string | null
  /** Something is stored but can't be read on this Mac. */
  unreadable: boolean
}

export interface ProviderView {
  address: string | null
  /** As stored; '' where the tier is blank and uses its default. */
  models: TierModels
  /** What each blank tier uses; '' where there is none. */
  defaults: TierModels
  /** Null when the preset takes no key. */
  key: KeyStatus | null
  missing: Missing[]
}

/**
 * True when he filled nothing in for this provider, so removing it loses nothing and needs no
 * question: no key saved (or stuck), no address of his own (a local model's preset address
 * doesn't count) and no model typed beyond the tier's default.
 */
export function untouched(id: ProviderId, v: ProviderView): boolean {
  if (v.key && (v.key.saved || v.key.unreadable)) return false
  const address = (v.address ?? '').trim()
  const presets = [
    CATALOGUE[id].address,
    ...(id === 'local' ? [OLLAMA_ADDRESS, LM_STUDIO_ADDRESS] : [])
  ]
  if (address && !presets.includes(address)) return false
  return TIERS.every((t) => {
    const m = v.models[t].trim()
    return !m || m === v.defaults[t]
  })
}

export interface AiView {
  active: ProviderId
  chosen: ProviderId
  /** The providers he set up, in the order he added them. */
  added: ProviderId[]
  keychain: boolean
  providers: Record<ProviderId, ProviderView>
}

/** What asking a service for its model list came back with. */
export type ModelCheck = { ok: true; models: string[] } | { ok: false; message: string }
