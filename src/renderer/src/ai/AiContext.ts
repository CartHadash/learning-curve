import { createContext } from 'react'
import type { AiView } from '../../../core/ai/providers'

/** Which AI teaches him, as `ai:get` last answered; null until it answers, or if it can't. */
export const AiContext = createContext<AiView | null>(null)

/**
 * Whether Claude on his own login teaches, so the Claude-only notices (sign-in, weekly usage,
 * leftover work) apply. An unknown view counts as the login, which is how every install starts.
 */
export const onClaudeLogin = (view: AiView | null | undefined): boolean =>
  (view?.active ?? 'claude-sub') === 'claude-sub'
