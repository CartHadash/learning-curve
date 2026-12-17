/** Which AI the learner chose, the settings that go with it, and the route each call takes. */
import {
  choose,
  isProviderId,
  missingFor,
  normalizeAddress,
  parseAiConfig,
  CATALOGUE,
  PROVIDER_IDS,
  providerFields,
  settle,
  withAdded,
  type AddressProblem,
  type AiConfig,
  type AiView,
  type Missing,
  type ProviderId,
  type ProviderView,
  type TierModels
} from '../../core/ai/providers'
import { codexTierDefaults, type CodexModel } from '../../core/ai/codex-models'
import { providerVars } from '../../core/ai/provider-errors'
import type { ErrorCode } from '../../core/engine/errors'
import type { CompatibleEndpoint } from '../engine/openai-compatible-backend'
import { tMain } from '../language/i18n'
import type { SettingsStore } from '../language/language-start'
import type { SecretBox } from './secret-box'

export type Route =
  | { kind: 'claude-sub' }
  | { kind: 'claude-key' }
  | { kind: 'compatible'; endpoint: CompatibleEndpoint }
  /** ChatGPT through Codex: the backend checks the sign-in itself and says what to do. */
  | { kind: 'codex'; models: TierModels }
  | { kind: 'not-ready'; code: ErrorCode; shown: string }

const SETTING = 'ai'
const MODEL_MAX = 200

/** The sentence for an address that can't be used. */
export function addressSentence(id: ProviderId, problem: AddressProblem): string {
  if (problem === 'foreign') return tMain('main.app.ai.address_foreign', providerVars(id, tMain))
  return tMain(
    problem === 'invalid' ? 'main.app.ai.address_invalid' : 'main.app.ai.address_insecure'
  )
}

export class AiSettings {
  private readonly connected: () => boolean

  constructor(
    private readonly deps: {
      settings: SettingsStore
      secrets: SecretBox
      /** Whether ChatGPT is connected, as last checked. */
      connected?: () => boolean
      /** The models the ChatGPT sign-in lists ([] when unknown). */
      codexModels?: () => CodexModel[]
    }
  ) {
    this.connected = deps.connected ?? (() => false)
  }

  /** ChatGPT's blank tiers run the models its sign-in lists. */
  private fallback(id: ProviderId): TierModels | undefined {
    return id === 'chatgpt-sub' ? codexTierDefaults(this.codexModels()) : undefined
  }

  /** The models the ChatGPT sign-in lists, for Settings' pickers. */
  codexModels(): CodexModel[] {
    return this.deps.codexModels?.() ?? []
  }

  config(): AiConfig {
    return parseAiConfig(this.deps.settings.get(SETTING), (id) => this.deps.secrets.has(id))
  }

  private missing(cfg: AiConfig, id: ProviderId): Missing[] {
    return missingFor(id, providerFields(cfg, id, this.fallback(id)), {
      key: CATALOGUE[id].key === 'none' ? false : this.deps.secrets.get(id) !== null,
      connected: this.connected()
    })
  }

  private ready = (cfg: AiConfig) => (id: ProviderId) => this.missing(cfg, id).length === 0

  private save(cfg: AiConfig): AiView {
    const next = settle(cfg, this.ready(cfg))
    const added = withAdded(next.added, next.active, next.chosen)
    this.deps.settings.set(SETTING, JSON.stringify({ ...next, added }))
    return this.view()
  }

  private known(id: ProviderId): void {
    if (!isProviderId(id)) throw new Error(tMain('main.app.ai.unknown_provider'))
  }

  /** A provider he can add or remove: known, and not a subscription. */
  private addable(id: ProviderId): void {
    this.known(id)
    if (CATALOGUE[id].group === 'subscription')
      throw new Error(tMain('main.app.ai.unknown_provider'))
  }

  view(): AiView {
    const cfg = this.config()
    const providers = {} as Record<ProviderId, ProviderView>
    for (const id of PROVIDER_IDS) {
      const { address, models, defaults } = providerFields(cfg, id, this.fallback(id))
      providers[id] = {
        address,
        models,
        defaults,
        key: CATALOGUE[id].key === 'none' ? null : this.deps.secrets.status(id),
        missing: this.missing(cfg, id)
      }
    }
    return {
      active: cfg.active,
      chosen: cfg.chosen,
      added: cfg.added,
      // Asking safeStorage reads the Keychain, and after an update (a new signature) macOS then
      // asks for his password while the app waits. With no key stored there is nothing to ask:
      // a save that finds no Keychain still says so.
      keychain: this.deps.secrets.anyStored() ? this.deps.secrets.available() : true,
      providers
    }
  }

  choose(id: ProviderId): AiView {
    this.known(id)
    const cfg = this.config()
    return this.save(choose(cfg, id, this.ready(cfg)))
  }

  add(id: ProviderId): AiView {
    this.addable(id)
    const cfg = this.config()
    if (cfg.added.includes(id)) return this.view()
    return this.save({ ...cfg, added: withAdded(cfg.added, id) })
  }

  /** Forgets a provider: its key, its settings and its place. The one in use can't go. */
  remove(id: ProviderId): AiView {
    this.addable(id)
    const cfg = this.config()
    if (cfg.active === id) throw new Error(tMain('main.app.ai.remove_in_use'))
    this.deps.secrets.remove(id)
    const providers = { ...cfg.providers }
    delete providers[id]
    return this.save({
      active: cfg.active,
      chosen: cfg.chosen === id ? cfg.active : cfg.chosen,
      added: cfg.added.filter((a) => a !== id),
      providers
    })
  }

  /** Saves the setting again, so a choice that was waiting can take over once it is ready. */
  settle(): AiView {
    return this.save(this.config())
  }

  update(id: ProviderId, patch: { address?: string; models?: Partial<TierModels> }): AiView {
    this.known(id)
    const cfg = this.config()
    const stored = { ...cfg.providers[id] }
    if (patch.address !== undefined) {
      if (!CATALOGUE[id].addressEditable) throw new Error(tMain('main.app.ai.address_fixed'))
      const result = normalizeAddress(id, patch.address)
      if (!result.ok) throw new Error(addressSentence(id, result.problem))
      stored.address = result.address
    }
    if (patch.models) {
      const models: Partial<TierModels> = { ...stored.models }
      for (const tier of ['quick', 'standard', 'careful'] as const) {
        const v = patch.models[tier]
        if (typeof v !== 'string') continue
        const name = v.trim().slice(0, MODEL_MAX)
        // Empty means default: a cleared tier leaves the stored value.
        if (name) models[tier] = name
        else delete models[tier]
      }
      stored.models = models
    }
    return this.save({
      ...cfg,
      added: withAdded(cfg.added, id),
      providers: { ...cfg.providers, [id]: stored }
    })
  }

  saveKey(id: ProviderId, key: string): AiView {
    this.known(id)
    this.deps.secrets.save(id, key)
    const cfg = this.config()
    return this.save({ ...cfg, added: withAdded(cfg.added, id) })
  }

  removeKey(id: ProviderId): AiView {
    this.known(id)
    this.deps.secrets.remove(id)
    return this.save(this.config())
  }

  route(): Route {
    const cfg = this.config()
    const id = cfg.active
    if (id === 'claude-sub') return { kind: 'claude-sub' }
    // Before the missing check: a ChatGPT that reads as not connected still goes to Codex, whose
    // own sign-in check gives the ChatGPT sentence (signed out, an API key, or Codex missing).
    if (CATALOGUE[id].kind === 'codex')
      return { kind: 'codex', models: providerFields(cfg, id, this.fallback(id)).effective }
    const first = this.missing(cfg, id)[0]
    if (first) {
      const names = providerVars(id, tMain)
      if (first === 'key')
        return {
          kind: 'not-ready',
          code: 'key-refused',
          shown: tMain('main.engine.errors.key_missing', names)
        }
      return {
        kind: 'not-ready',
        code: 'other',
        shown:
          first === 'standard'
            ? tMain('main.engine.errors.model_missing', names)
            : tMain('main.engine.errors.address_missing', names)
      }
    }
    if (id === 'claude-key') return { kind: 'claude-key' }
    const endpoint = this.endpoint(id)
    return endpoint
      ? { kind: 'compatible', endpoint }
      : {
          kind: 'not-ready',
          code: 'other',
          shown: tMain('main.engine.errors.address_missing', providerVars(id, tMain))
        }
  }

  /** The endpoint for a compatible provider; `address` is only used for an editable one (Check). */
  endpoint(id: ProviderId, address?: string): CompatibleEndpoint | null {
    this.known(id)
    const preset = CATALOGUE[id]
    if (preset.kind !== 'compatible') return null
    const fields = providerFields(this.config(), id, this.fallback(id))
    let baseUrl = fields.address ?? ''
    if (preset.addressEditable && address !== undefined) {
      const result = normalizeAddress(id, address)
      if (!result.ok) return null
      baseUrl = result.address
    }
    if (!baseUrl) return null
    return {
      provider: id,
      baseUrl,
      key: preset.key === 'none' ? null : this.deps.secrets.get(id),
      models: fields.effective,
      sendEffort: preset.sendEffort
    }
  }
}
