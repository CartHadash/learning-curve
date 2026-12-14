// Pure rules for reading a Codex run's events. The shapes mirror the types in
// @openai/codex-sdk 0.174.0 (ThreadEvent, ThreadItem), cut to what we read.
import type { TokenTotals } from '../usage/sum'

export interface CodexItem {
  id?: string
  type: string
  text?: string
  server?: string
  message?: string
}
export interface CodexUsage {
  input_tokens?: number
  cached_input_tokens?: number
  output_tokens?: number
}
export type CodexEvent =
  | { type: 'thread.started'; thread_id: string }
  | { type: 'turn.started' }
  | { type: 'item.started' | 'item.updated' | 'item.completed'; item: CodexItem }
  | { type: 'turn.completed'; usage?: CodexUsage }
  | { type: 'turn.failed'; error?: { message?: string } }
  | { type: 'error'; message?: string }

/** Item types a lesson run may produce. Anything else stops it (fail closed). */
export const ALLOWED_ITEMS: readonly string[] = ['agent_message', 'reasoning', 'todo_list', 'error']

/** What a run may not do: the item type that broke the rule, else null. */
export function forbidden(ev: CodexEvent, ours: string | null): string | null {
  if (ev.type !== 'item.started' && ev.type !== 'item.updated' && ev.type !== 'item.completed') {
    return null
  }
  const { item } = ev
  if (item.type === 'mcp_tool_call') return ours !== null && item.server === ours ? null : item.type
  return ALLOWED_ITEMS.includes(item.type) ? null : item.type
}

export function codexUsage(u: CodexUsage | undefined): TokenTotals {
  const cached = u?.cached_input_tokens ?? 0
  return {
    input: (u?.input_tokens ?? 0) - cached,
    cacheRead: cached,
    cacheWrite: 0,
    output: u?.output_tokens ?? 0
  }
}

export const isLimitMessage = (message: string): boolean =>
  /usage limit|rate limit|limit (?:has been |was )?reached|quota|too many requests/i.test(message)

export type CodexLogin = 'chatgpt' | 'api-key' | 'signed-out' | 'missing'
export type ChatGptState =
  | { step: 'status'; login: CodexLogin }
  /** hasUrl: the login printed its sign-in address (kept in main: it carries OAuth state). */
  | { step: 'waiting'; since: number; hasUrl: boolean }
  | { step: 'failed'; reason: 'exited' | 'timed-out' | 'cancelled'; login: CodexLogin }

export function parseCodexLogin(output: string): Exclude<CodexLogin, 'missing'> {
  if (/not logged in/i.test(output)) return 'signed-out'
  if (/^\s*Logged in using ChatGPT\s*$/im.test(output)) return 'chatgpt'
  if (/^\s*(?:API key configured|Logged in using an? API key)/im.test(output)) return 'api-key'
  return 'signed-out'
}
