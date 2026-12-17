/** The `ai:*` channels behind Settings › AI model. Nothing here logs a payload, key or header. */
import { ipcMain, shell } from 'electron'
import { providerVars } from '../../core/ai/provider-errors'
import {
  isProviderId,
  normalizeAddress,
  CATALOGUE,
  type ModelCheck,
  type ProviderId,
  type TierModels
} from '../../core/ai/providers'
import type { Channel, Req, Res } from '../../shared/ipc'
import { tMain } from '../language/i18n'
import { addressSentence, type AiSettings } from './ai-settings'
import { checkModels } from './check-models'

const KEY_MAX = 512
const ADDRESS_MAX = 500
const MODEL_MAX = 200

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

function provider(p: { provider?: unknown } | undefined): ProviderId {
  if (!isProviderId(p?.provider)) throw new Error(tMain('main.app.ai.unknown_provider'))
  return p.provider
}

/** A string within `max` characters, or undefined when it was left out. */
function text(value: unknown, max: number): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length > max)
    throw new Error(tMain('main.app.ai.bad_value'))
  return value
}

export function registerAiHandlers(deps: {
  ai: AiSettings
  changed: () => void
  fetch?: typeof fetch
  /** Opens a web page in his browser. */
  open?: (url: string) => Promise<void>
}): void {
  const { ai, changed } = deps
  const open = deps.open ?? ((url: string) => shell.openExternal(url))
  const done = <T>(view: T): T => {
    changed()
    return view
  }

  handle('ai:get', () => ai.view())
  handle('ai:chatgpt-models', () => ai.codexModels().map((m) => m.slug))
  handle('ai:choose', (p) => done(ai.choose(provider(p))))
  handle('ai:set', (p) => {
    const id = provider(p)
    const address = text(p.address, ADDRESS_MAX)
    const models: Partial<TierModels> = {}
    if (p.models !== undefined) {
      if (typeof p.models !== 'object' || p.models === null)
        throw new Error(tMain('main.app.ai.bad_value'))
      for (const tier of ['quick', 'standard', 'careful'] as const) {
        const v = text((p.models as Record<string, unknown>)[tier], MODEL_MAX)
        if (v !== undefined) models[tier] = v
      }
    }
    return done(ai.update(id, { address, models }))
  })
  handle('ai:save-key', (p) => {
    const id = provider(p)
    if (typeof p.key !== 'string' || p.key.length > KEY_MAX)
      throw new Error(tMain('main.app.ai.bad_value'))
    return done(ai.saveKey(id, p.key))
  })
  handle('ai:remove-key', (p) => done(ai.removeKey(provider(p))))
  handle('ai:add', (p) => done(ai.add(provider(p))))
  handle('ai:remove', (p) => done(ai.remove(provider(p))))
  handle('ai:open-key-page', async (p) => {
    const url = CATALOGUE[provider(p)].keyUrl
    if (url?.startsWith('https://')) await open(url)
  })
  handle('ai:check', async (p): Promise<ModelCheck> => {
    const id = provider(p)
    const address = text(p.address, ADDRESS_MAX)
    if (CATALOGUE[id].kind !== 'compatible') throw new Error(tMain('main.app.ai.unknown_provider'))
    if (address !== undefined && CATALOGUE[id].addressEditable) {
      const typed = normalizeAddress(id, address)
      if (!typed.ok) return { ok: false, message: addressSentence(id, typed.problem) }
    }
    const endpoint = ai.endpoint(id, address)
    if (!endpoint)
      return {
        ok: false,
        message: tMain('main.engine.errors.address_missing', providerVars(id, tMain))
      }
    if (CATALOGUE[id].key === 'required' && !endpoint.key)
      return {
        ok: false,
        message: tMain('main.engine.errors.key_missing', providerVars(id, tMain))
      }
    return checkModels(endpoint, deps.fetch)
  })
}
