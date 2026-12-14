/**
 * Writes one numbers-only row per Claude run (first-run setup design §7): when, which job, model,
 * tokens, how long, the error code if it failed, and the weekly plan percentage before and after.
 * Never the prompt, the reply or the error message.
 */
import { classifyError } from '../../core/engine/errors'
import type { UsageRepo } from '../db/usage-repo'
import type { ModelBackend, TurnResult } from './model-backend'

export interface UsageLogDeps {
  repo: Pick<UsageRepo, 'addCall'>
  /** The weekly limit's percentage as last reported, or null. */
  weekPercent: () => number | null
  now: () => number
}

export function withUsageLog(backend: ModelBackend, deps: UsageLogDeps): ModelBackend {
  return {
    async runTurn(req) {
      // Logging must never stop a turn: a throwing clock or plan reader falls back quietly.
      const safe = <T>(read: () => T, fallback: T): T => {
        try {
          return read()
        } catch {
          return fallback
        }
      }
      const start = safe(deps.now, Date.now())
      const weekBefore = safe(deps.weekPercent, null)
      let result: TurnResult | null = null
      let error: string | null = null
      try {
        result = await backend.runTurn(req)
        return result
      } catch (e) {
        const code = (e as { code?: unknown } | null)?.code
        error =
          typeof code === 'string' && e instanceof Error && e.name === 'BackendError'
            ? code
            : classifyError({ message: e instanceof Error ? e.message : String(e) })
        throw e
      } finally {
        try {
          const u = result?.usage
          deps.repo.addCall({
            at: new Date(start).toISOString(),
            job: req.job.kind,
            model: result?.models?.[0] ?? req.model ?? null,
            effort: req.effort ?? null,
            input: u?.input ?? null,
            cacheRead: u?.cacheRead ?? null,
            cacheWrite: u?.cacheWrite ?? null,
            output: u?.output ?? null,
            ms: Math.max(0, safe(deps.now, start) - start),
            error,
            weekBefore,
            weekAfter: safe(deps.weekPercent, null),
            lesson: req.job.kind === 'lesson' ? (req.job.sessionId ?? null) : null
          })
        } catch (e) {
          console.error('[usage] could not record a run', e instanceof Error ? e.message : e)
        }
      }
    }
  }
}
