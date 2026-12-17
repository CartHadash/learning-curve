// What the banner over the main screen says about the AI he uses.
import type { AiView } from '../../../core/ai/providers'
import type { ClaudeStatus } from '../../../core/types'
import { signInMessage } from '../../../core/setup/sign-in'
import type { TFunction } from '../../../shared/i18n'
import { onClaudeLogin } from '../ai/AiContext'
import { providerShort } from '../ai/names'

/**
 * What the banner says about the AI he uses, or null when nothing needs doing. An AI he chose that
 * isn't ready yet gets its own fix (Claude still teaches meanwhile, but he no longer means to use
 * it); Claude's sign-in only matters while Claude on his own login is the one he chose.
 */
export function aiBannerMessage(
  ai: AiView | null,
  claude: { status?: ClaudeStatus; message: string | null } | null,
  t: TFunction
): string | null {
  if (ai && ai.chosen !== ai.active) {
    const name = providerShort(ai.chosen, t)
    const missing = ai.providers[ai.chosen]?.missing[0]
    const waiting = t('app.sign_in.chosen_waiting', {
      providerStart: name.charAt(0).toLocaleUpperCase() + name.slice(1)
    })
    return missing ? `${waiting} ${t(`settings.ai.missing.${missing}`)}` : waiting
  }
  if (!onClaudeLogin(ai)) return null
  return claude?.status ? signInMessage(claude.status, t) : (claude?.message ?? null)
}
