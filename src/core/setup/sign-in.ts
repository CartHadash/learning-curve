import { tEn, type TFunction } from '../../shared/i18n'
import type { ClaudeStatus } from '../types'

/** The command that installs Claude Code on a Mac (Anthropic's own installer). */
export const CLAUDE_INSTALL_COMMAND = 'curl -fsSL https://claude.ai/install.sh | bash'

/** The banner text for a status that needs attention, or null when all is well. */
export function signInMessage(s: ClaudeStatus, t: TFunction = tEn): string | null {
  if (!s.installed) return t('app.sign_in.not_installed')
  if (!s.loggedIn) return t('app.sign_in.signed_out')
  if (s.expiresInDays !== null && s.expiresInDays <= 5)
    return t('app.sign_in.expires', { count: s.expiresInDays })
  return null
}
