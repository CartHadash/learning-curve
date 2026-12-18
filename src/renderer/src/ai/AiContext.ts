import { createContext } from 'react'
import { CATALOGUE, type AiView } from '../../../core/ai/providers'
import { isFreePlan } from '../../../core/setup/sign-in-plan'
import type { ClaudeStatus } from '../../../core/types'

/** Which AI teaches him, as `ai:get` last answered; null until it answers, or if it can't. */
export const AiContext = createContext<AiView | null>(null)

/**
 * Whether Claude on his own login teaches, so the Claude-only notices (sign-in, weekly usage,
 * leftover work) apply. An unknown view counts as the login, which is how every install starts.
 */
export const onClaudeLogin = (view: AiView | null | undefined): boolean =>
  (view?.active ?? 'claude-sub') === 'claude-sub'

/**
 * Whether the AI in use can teach right now. One still missing a key or a sign-in can't; Claude
 * also needs Claude Code installed, and on his own login a sign-in on a paid plan. A Claude status
 * not known yet counts as able, as nothing has said otherwise.
 */
export function activeCanTeach(view: AiView, claude: ClaudeStatus | null | undefined): boolean {
  if (view.providers[view.active]?.missing.length) return false
  if (CATALOGUE[view.active].kind !== 'sdk' || !claude) return true
  if (!claude.installed) return false
  return view.active !== 'claude-sub' || (claude.loggedIn && !isFreePlan(claude.plan))
}
