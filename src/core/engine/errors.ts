/** Turns whatever went wrong in a turn into one of a few cases, each with a plain-English fix. */
import { tEn, type TFunction } from '../../shared/i18n'

export type ErrorCode =
  | 'signed-out'
  | 'key-refused'
  | 'quota'
  | 'busy'
  | 'network'
  | 'resume-failed'
  | 'stopped'
  | 'other'

/** SDK assistant-message error codes (SDKAssistantMessageError) mapped to our cases. */
const SDK_CODES: Record<string, ErrorCode> = {
  authentication_failed: 'signed-out',
  oauth_org_not_allowed: 'signed-out',
  verification_required: 'signed-out',
  cloud_credential_error: 'signed-out',
  rate_limit: 'quota',
  billing_error: 'quota',
  account_on_hold: 'quota',
  overloaded: 'busy',
  server_error: 'busy'
}

export function classifyError(e: { sdkError?: string; message?: string }): ErrorCode {
  if (e.sdkError && SDK_CODES[e.sdkError]) return SDK_CODES[e.sdkError]
  const m = (e.message ?? '').toLowerCase()
  // "bound to a different conversation": the newest Claude models refuse a conversation whose
  // instructions changed (an app update, a new voice); the lesson goes on from our transcript.
  if (
    /no conversation found|session .*not found|could not resume|bound to a different conversation/.test(
      m
    )
  )
    return 'resume-failed'
  if (
    /not (logged|signed) in|please run \/login|authentication|unauthori[sz]ed|\b401\b|oauth token/.test(
      m
    )
  )
    return 'signed-out'
  if (/usage limit|rate limit|\b429\b|quota|limit reached/.test(m)) return 'quota'
  if (/overloaded|\b529\b|\b5\d\d\b server/.test(m)) return 'busy'
  if (/enotfound|econnreset|econnrefused|etimedout|network|fetch failed|socket hang up/.test(m))
    return 'network'
  return 'other'
}

/**
 * The fix he reads for each case, in the language of `t` (main passes `tMain`). `classifyError`
 * above matches the SDK's English messages, so it never changes with the language.
 */
export function errorMessage(code: ErrorCode, detail?: string, t: TFunction = tEn): string {
  switch (code) {
    case 'signed-out':
      return t('main.engine.errors.signed_out')
    case 'key-refused':
      return t('main.engine.errors.key_refused_generic')
    case 'quota':
      return t('main.engine.errors.quota')
    case 'busy':
      return t('main.engine.errors.busy')
    case 'network':
      return t('main.engine.errors.network')
    case 'resume-failed':
      return t('main.engine.errors.resume_failed')
    case 'stopped':
      return t('main.engine.errors.stopped')
    case 'other':
      return detail
        ? t('main.engine.errors.other_detail', { detail })
        : t('main.engine.errors.other')
  }
}
