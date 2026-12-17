/** Turns a failed request to an OpenAI-compatible service into a case and a sentence he can act on. */
import { tEn, type TFunction } from '../../shared/i18n'
import type { ErrorCode } from '../engine/errors'
import { CATALOGUE, localeId, type ProviderId } from './catalogue'

export type ProviderFault = { kind: 'http'; status: number; body: string } | { kind: 'network' }

export interface FaultContext {
  provider: ProviderId
  /** The endpoint's base URL. */
  address: string
  model: string
  hadImages: boolean
}

/** The provider's name as it reads inside a sentence ("the service", "OpenAI"). */
export function providerLabel(id: ProviderId, t: TFunction): string {
  return (
    CATALOGUE[id].name ??
    t(`main.engine.providers.${localeId(id)}` as 'main.engine.providers.claude_sub')
  )
}

/**
 * What a sentence about the provider needs: `provider` for its name inside the sentence, and
 * `providerStart` for a sentence that begins with it ("The service didn't accept the key.").
 */
export function providerVars(
  id: ProviderId,
  t: TFunction
): { provider: string; providerStart: string } {
  const provider = providerLabel(id, t)
  return { provider, providerStart: provider.charAt(0).toLocaleUpperCase() + provider.slice(1) }
}

/** The error's own message, whether the body is one error or an array of them. */
function errorMessageOf(body: string): string | null {
  try {
    const json = JSON.parse(body) as unknown
    const parsed = (Array.isArray(json) ? json[0] : json) as
      { error?: { message?: unknown } | string } | undefined
    const e = parsed?.error
    const message = typeof e === 'string' ? e : e?.message
    return typeof message === 'string' && message.trim() ? message.trim() : null
  } catch {
    return null
  }
}

/** Gemini answers a bad key with a 400; only wording that says the key itself is bad counts. */
function saysKeyInvalid(body: string): boolean {
  if (/API_KEY_INVALID/.test(body)) return true
  const m = errorMessageOf(body)
  return (
    m !== null &&
    (/api[ _]?key (is |was )?(not valid|invalid|expired)/i.test(m) ||
      /invalid api[ _]?key/i.test(m))
  )
}

/**
 * The conversation no longer fits the model's context window. Services word it differently; these
 * are the common wordings (OpenAI and services copying it, OpenRouter, Anthropic, llama.cpp, Ollama).
 */
export const saysContextTooLong = (body: string): boolean =>
  /context_length_exceeded|maximum context length|context window exceeded|exceeds? (the )?(available |model's )?context (length|size|window)|too many tokens|prompt is too long/i.test(
    body
  )

const CAP = 200
const cap = (text: string): string => (text.length > CAP ? `${text.slice(0, CAP)}…` : text)

function bodyDetail(status: number, body: string): string {
  const message = errorMessageOf(body)
  if (message) return cap(message)
  const text = body.trim()
  if (text.startsWith('<')) return String(status) // an HTML page from a proxy
  return text.slice(0, CAP) || String(status)
}

export function describeFault(
  f: ProviderFault,
  ctx: FaultContext,
  t: TFunction = tEn
): { code: ErrorCode; shown: string } {
  const names = providerVars(ctx.provider, t)
  // No escaping options here: makeI18n (shared/i18n.ts) already turns HTML escaping off.
  const at = 'main.engine.errors.'
  if (f.kind === 'network') {
    return CATALOGUE[ctx.provider].local
      ? {
          code: 'network',
          shown: t(`${at}local_down`, {
            address: ctx.address
          })
        }
      : { code: 'network', shown: t(`${at}provider_network`, names) }
  }
  const { status, body } = f
  if (status === 401 || status === 403 || (status === 400 && saysKeyInvalid(body)))
    return { code: 'key-refused', shown: t(`${at}key_refused`, names) }
  if (status === 402 || status === 429)
    return { code: 'quota', shown: t(`${at}provider_quota`, names) }
  if (status === 404) {
    return /model/i.test(body)
      ? { code: 'other', shown: t(`${at}model_not_found`, { model: ctx.model }) }
      : { code: 'other', shown: t(`${at}wrong_address`, { address: ctx.address }) }
  }
  // Checked after the limits above, so a 429 about tokens per minute stays a limit.
  if (saysContextTooLong(body))
    return { code: 'other', shown: t(`${at}context_too_long`, { model: ctx.model }) }
  if (ctx.hadImages && /image|vision|multimodal/i.test(body))
    return { code: 'other', shown: t(`${at}no_pictures`) }
  if (status >= 500 && status <= 599) return { code: 'busy', shown: t(`${at}provider_busy`, names) }
  return {
    code: 'other',
    shown: t(`${at}provider_other`, {
      ...names,
      detail: bodyDetail(status, body)
    })
  }
}

/** A 400 or 422 that complains about `reasoning_effort`: retry once without it. */
export const rejectsEffort = (status: number, body: string): boolean =>
  (status === 400 || status === 422) && /reasoning/i.test(body)
