/** Asks an OpenAI-compatible service for its model list, so Settings can show what is available. */
import { describeFault } from '../../core/ai/provider-errors'
import type { ModelCheck } from '../../core/ai/providers'
import { scrub } from '../../core/ai/scrub'
import { tMain } from '../language/i18n'
import type { CompatibleEndpoint } from '../engine/openai-compatible-backend'

const TIMEOUT_MS = 15_000

export async function checkModels(
  endpoint: CompatibleEndpoint,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = TIMEOUT_MS
): Promise<ModelCheck> {
  const ctx = {
    provider: endpoint.provider,
    address: endpoint.baseUrl,
    model: '',
    hadImages: false
  }
  const fail = (fault: Parameters<typeof describeFault>[0]): ModelCheck => ({
    ok: false,
    message: describeFault(fault, ctx, tMain).shown
  })
  const headers: Record<string, string> = {}
  if (endpoint.key) headers.Authorization = `Bearer ${endpoint.key}`
  let res: Response
  try {
    res = await fetchFn(`${endpoint.baseUrl}/models`, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch {
    return fail({ kind: 'network' })
  }
  let text: string
  try {
    text = await res.text()
  } catch {
    return fail({ kind: 'network' })
  }
  if (!res.ok)
    return fail({
      kind: 'http',
      status: res.status,
      body: scrub(text, endpoint.key ? [endpoint.key] : [])
    })
  try {
    const data = (JSON.parse(text) as { data?: unknown }).data
    if (!Array.isArray(data)) throw new Error('shape')
    const ids = data
      .map((m) => (m as { id?: unknown } | null)?.id)
      .filter((id): id is string => typeof id === 'string' && id !== '')
      .map((id) => id.replace(/^models\//, ''))
    return { ok: true, models: [...new Set(ids)].sort() }
  } catch {
    return fail({ kind: 'http', status: res.status, body: '' })
  }
}
