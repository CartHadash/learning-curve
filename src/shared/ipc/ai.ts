/** IPC channels for model choice, ChatGPT, running Claude jobs and usage. Combined into IpcContract in ../ipc.ts. */
import type { UsageState } from '../../core/usage/usage'
import type { UsageReport } from '../../core/usage/report'
import type { AiView, ModelCheck, ProviderId, TierModels } from '../../core/ai/providers'
import type { ChatGptState } from '../../core/ai/codex-events'
import type { ClaudeStatus } from '../../core/types'

import type { ClaudeJob } from '../ipc'

export interface AiChannels {
  /** Claude runs going on now (lessons, papers, graph updates…), for the sidebar. */
  'claude:jobs': { req: void; res: ClaudeJob[] }
  /** Ends a run's whole process group; a lesson stops the same way as its own Stop. */
  'claude:stop': { req: { id: string }; res: void }
  /** The launch notice about runs an earlier session left going, given once, else null. */
  'claude:leftovers': { req: void; res: string | null }
  'usage:get': { req: void; res: UsageState | null }
  /** Settings › Your data › Usage report: numbers only, exactly what Save report… writes. */
  'usage:report': { req: void; res: UsageReport }
  /** Saves the usage report as JSON where he chooses; the path, or null when he cancels. */
  'usage:save': { req: void; res: string | null }
  'claude:status': { req: void; res: { status: ClaudeStatus; message: string | null } }
  'ai:get': { req: void; res: AiView }
  /** The models the ChatGPT sign-in lists, Codex's own pick first ([] when unknown). */
  'ai:chatgpt-models': { req: void; res: string[] }
  'ai:choose': { req: { provider: ProviderId }; res: AiView }
  'ai:set': {
    req: { provider: ProviderId; address?: string; models?: Partial<TierModels> }
    res: AiView
  }
  'ai:save-key': { req: { provider: ProviderId; key: string }; res: AiView }
  'ai:remove-key': { req: { provider: ProviderId }; res: AiView }
  'ai:check': { req: { provider: ProviderId; address?: string }; res: ModelCheck }
  'ai:add': { req: { provider: ProviderId }; res: AiView }
  'ai:remove': { req: { provider: ProviderId }; res: AiView }
  'ai:open-key-page': { req: { provider: ProviderId }; res: void }
  /** ChatGPT's sign-in through Codex: a login still waiting, or how Codex is signed in. */
  'chatgpt:status': { req: void; res: ChatGptState }
  /** Starts Codex's own sign-in (it opens the browser); its steps arrive as `chatgpt` updates. */
  'chatgpt:connect': { req: void; res: void }
  'chatgpt:cancel': { req: void; res: void }
  /** Opens the sign-in page the running login printed again (main keeps the address). */
  'chatgpt:open': { req: void; res: void }
}
