/**
 * The one place Learning Curve depends on how a model is reached. Every job calls a ModelBackend;
 * the app's is the ProviderRouter, which sends each run to Claude on his login (AgentSdkBackend),
 * Claude with a key, or an OpenAI-compatible service.
 */
import { classifyError, errorMessage, type ErrorCode } from '../../core/engine/errors'
import type { TFunction } from '../../shared/i18n'
import { tMain } from '../language/i18n'
import type { ToolName } from '../../core/engine/tool-schemas'
import type { TokenTotals } from '../../core/usage/sum'
import type { Job } from '../../core/processes/claude-processes'

export interface TurnImage {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'
  base64: string
}

export interface ToolResult {
  text: string
  isError?: boolean
  /** A picture for the model to look at (a library page drawn by view_page). */
  image?: TurnImage
  /**
   * The turn is over after this call (core/engine/turn-end.ts): the backend stops the run without
   * another model call. Ignored on an error, which the model must be able to put right.
   */
  endTurn?: boolean
}

export interface TurnRequest {
  systemPrompt: string
  /** The learner turn: header plus his goal or answer (or a replayed transcript). */
  text: string
  images: TurnImage[]
  /** The SDK session to continue, or null to start a fresh conversation. */
  resumeId: string | null
  model: string
  /** The Agent SDK effort level; left out, the model's own default applies. */
  effort?: string
  /** Called with each piece of teacher text as it streams in. */
  onText(delta: string): void
  /**
   * The words of a check or question while its call streams in: the whole text so far, each time
   * it grows (core/engine/partial-words.ts). The call itself still brings the finished words.
   */
  onWords?(words: string): void
  /** Called for each tool call; the result text (and picture, if any) is returned to the model. */
  onToolCall(name: string, args: unknown): Promise<ToolResult>
  /**
   * Called whenever anything at all arrives from the model (a streamed piece of text or thinking,
   * a tool call being written, a retry notice, a raw event), so the turn runner can tell a long
   * think from a run that has gone silent for good (stall-watch.ts).
   */
  onActivity?(): void
  signal?: AbortSignal
  /** The tools this turn offers (default: the lesson's). */
  tools?: ToolName[]
  /** A plain answer with no lesson tools (side questions). */
  toolless?: boolean
  /** What this run is doing: shown in the sidebar and recorded with its process. */
  job: Job
}

export class BackendError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    /** A finished sentence for the learner, already in his language (other providers). */
    public readonly shown?: string
  ) {
    super(message)
    this.name = 'BackendError'
  }
}

/**
 * What a failed run tells him, and its case: the backend's own finished sentence when it has one
 * (other providers), else the usual fix for the case, with the error's message as the detail.
 */
export function failureText(e: unknown, t: TFunction = tMain): { code: ErrorCode; text: string } {
  const code = e instanceof BackendError ? e.code : classifyError({ message: String(e) })
  if (e instanceof BackendError && e.shown) return { code, text: e.shown }
  return { code, text: errorMessage(code, e instanceof Error ? e.message : String(e), t) }
}

/** What a finished turn reports: Claude's session, and how full its context was at the end. */
export interface TurnResult {
  sessionId: string
  contextTokens?: number
  /**
   * When the run started a new conversation: how full the context was at its first call, before
   * any reply (the instructions, the tools and the first message). Compaction counts only what
   * the conversation adds to this (core/engine/compaction.ts).
   */
  baseTokens?: number
  contextWindow?: number
  /** Tokens summed over every model call in the run, each message counted once. */
  usage?: TokenTotals
  /** The models that answered. */
  models?: string[]
}

export interface ModelBackend {
  /** Runs one teacher turn to completion. Throws BackendError on failure. */
  runTurn(req: TurnRequest): Promise<TurnResult>
}
