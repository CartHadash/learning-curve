/**
 * The one backend every job uses: it reads the learner's AI choice once per run and sends the run
 * to Claude on his login, Claude with his key, an OpenAI-compatible service, or ChatGPT through
 * Codex. Every failure leaves through one place, which takes any saved key out of its text.
 */
import { scrub } from '../../core/ai/scrub'
import { providerVars } from '../../core/ai/provider-errors'
import { classifyError } from '../../core/engine/errors'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest,
  type TurnResult
} from '../engine/model-backend'
import type { OpenAiCompatibleBackend } from '../engine/openai-compatible-backend'
import type { CodexBackend } from '../engine/codex-backend'
import { codexFailure } from '../engine/codex-errors'
import { tMain } from '../language/i18n'
import type { Route } from './ai-settings'

export class ProviderRouter implements ModelBackend {
  constructor(
    private readonly deps: {
      /** Where runs go now (AiSettings.route). */
      route: () => Route
      /** Claude on his Claude Code login. */
      subscription: ModelBackend
      /** Claude Code with the Anthropic key typed into Settings. */
      withKey: ModelBackend
      compatible: Pick<OpenAiCompatibleBackend, 'run'>
      /** ChatGPT through Codex; without it a codex route is not ready. */
      codex?: Pick<CodexBackend, 'run'>
      /** Every saved key, to take out of error text. */
      secrets: () => string[]
    }
  ) {}

  async runTurn(req: TurnRequest): Promise<TurnResult> {
    // Read once: a choice changed mid-run applies from the next run, not to this one.
    const route = this.deps.route()
    try {
      switch (route.kind) {
        case 'not-ready':
          throw new BackendError(route.code, route.shown, route.shown)
        case 'claude-sub':
          return await this.deps.subscription.runTurn(req)
        case 'claude-key':
          return await this.deps.withKey.runTurn(req)
        case 'compatible':
          return await this.deps.compatible.run(route.endpoint, req)
        case 'codex': {
          if (!this.deps.codex) {
            const shown = tMain('main.engine.errors.chatgpt_missing')
            throw new BackendError('other', shown, shown)
          }
          return await this.deps.codex.run(route.models, req)
        }
      }
    } catch (e) {
      throw this.failure(e, route)
    }
  }

  private failure(e: unknown, route: Route): BackendError {
    let secrets: string[] = []
    try {
      secrets = this.deps.secrets()
    } catch {
      // The keys can't be read (the database closes at quit): scrub by their shape alone, and
      // keep the real failure rather than this one.
    }
    const clean = (text: string): string => scrub(text, secrets)
    let err: BackendError
    if (e instanceof BackendError) {
      const message = clean(e.message)
      const shown = e.shown === undefined ? undefined : clean(e.shown)
      // Nothing to hide: the same error, stack and all.
      err =
        message === e.message && shown === e.shown ? e : new BackendError(e.code, message, shown)
    } else {
      const message = e instanceof Error ? e.message : String(e)
      err = new BackendError(classifyError({ message }), clean(message))
    }
    // On ChatGPT, never Claude's sentences (they name Claude and Claude Code's fixes).
    if (route.kind === 'codex') return codexFailure(err)
    if (route.kind !== 'claude-key') return err
    // Claude Code calls a refused key "not signed in", and a key's limit is Anthropic's, not his plan's.
    const names = providerVars('claude-key', tMain)
    if (err.code === 'signed-out')
      return new BackendError(
        'key-refused',
        err.message,
        tMain('main.engine.errors.key_refused', names)
      )
    if (err.code === 'quota')
      return new BackendError(
        'quota',
        err.message,
        tMain('main.engine.errors.provider_quota', names)
      )
    return err
  }
}
