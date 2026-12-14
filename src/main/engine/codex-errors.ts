/**
 * What a failed Codex run tells him, always in ChatGPT's and Codex's words: the usual sentences
 * (`errorMessage`) speak of Claude and Claude Code's fixes, which are wrong on this route.
 */
import { isLimitMessage } from '../../core/ai/codex-events'
import { providerVars } from '../../core/ai/provider-errors'
import { classifyError, type ErrorCode } from '../../core/engine/errors'
import { tMain } from '../language/i18n'
import { BackendError } from './model-backend'

const at = 'main.engine.errors.'

/** The bundled program (or the SDK that starts it) can't be found or run. */
const PROGRAM_MISSING =
  /\bspawn\b.*\b(?:ENOENT|EACCES)\b|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED|Cannot find (?:module|package)/i

/** How the SDK reports the codex program ending with an error. */
const EXITED = /Codex Exec exited/i

/** About how much of Codex's text the sentence he reads may quote. */
const DETAIL_CAP = 300

/**
 * The part of a failure worth quoting to him: Codex's last non-empty line (its stderr can hold
 * config warnings and tracing above the real error), cut at a word near DETAIL_CAP with "…".
 * The whole text stays in the error's message, for debugging only.
 */
export function briefDetail(message: string): string {
  const lines = message
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const last = lines.at(-1) ?? ''
  if (last.length <= DETAIL_CAP) return last
  const cut = last.slice(0, DETAIL_CAP)
  const space = cut.lastIndexOf(' ')
  return `${(space > DETAIL_CAP / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

function sentence(code: ErrorCode, message: string): { code: ErrorCode; shown: string } {
  const names = providerVars('chatgpt-sub', tMain)
  if (PROGRAM_MISSING.test(message)) return { code: 'other', shown: tMain(`${at}chatgpt_missing`) }
  switch (code) {
    case 'signed-out':
      return { code, shown: tMain(`${at}chatgpt_signed_out`) }
    case 'quota':
      return { code, shown: tMain(`${at}chatgpt_limit`, { message }) }
    case 'network':
      return { code, shown: tMain(`${at}provider_network`, names) }
    case 'busy':
      return { code, shown: tMain(`${at}provider_busy`, names) }
    default: {
      const detail = briefDetail(message)
      return {
        code: 'other',
        shown: EXITED.test(message)
          ? tMain(`${at}chatgpt_exited`, { detail })
          : tMain(`${at}provider_other`, { ...names, detail })
      }
    }
  }
}

/**
 * Any failure of a Codex run as a BackendError with a ChatGPT sentence. One that already has its
 * sentence, a Stop and a failed resume (whose usual sentences never name Claude) pass unchanged.
 */
export function codexFailure(e: unknown): BackendError {
  if (e instanceof BackendError) {
    if (e.shown !== undefined || e.code === 'stopped' || e.code === 'resume-failed') return e
    const { code, shown } = sentence(e.code, e.message)
    return new BackendError(code, e.message, shown)
  }
  const message = e instanceof Error ? e.message : String(e)
  const { code, shown } = sentence(
    isLimitMessage(message) ? 'quota' : classifyError({ message }),
    message
  )
  return new BackendError(code, message, shown)
}
