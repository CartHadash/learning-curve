/**
 * Runs teacher turns through an OpenAI-compatible chat API (OpenAI, Gemini, OpenRouter, Ollama,
 * LM Studio…) with its own tool loop. These services keep no conversation between calls, so this
 * backend keeps each lesson and setup conversation in memory under an id of its own, for the
 * endpoint it was held with. Only the app's lesson tools are offered, and the key goes only to the
 * endpoint it belongs to and is scrubbed from anything we show.
 */
import { randomUUID } from 'node:crypto'
import { LESSON_TOOLS, type ToolName } from '../../core/engine/tool-schemas'
import { isEffort } from '../../core/lesson/lesson-options'
import { modelFor, type ProviderId, type TierModels } from '../../core/ai/providers'
import { scrub } from '../../core/ai/scrub'
import { chatTools, parseToolArgs, validateToolArgs } from '../../core/ai/tool-json'
import { tidyToolArgs } from '../../core/engine/tidy-tool-args'
import { withOtherModelsNote } from '../../core/ai/other-models-note'
import {
  SseLines,
  sumChatUsage,
  ToolCallJoiner,
  type ChatUsage,
  type JoinedCall,
  type ToolCallDelta
} from '../../core/ai/chat-stream'
import { WordsWatcher } from '../../core/engine/partial-words'
import {
  describeFault,
  rejectsEffort,
  type FaultContext,
  type ProviderFault
} from '../../core/ai/provider-errors'
import type { Job } from '../../core/processes/claude-processes'
import { tMain } from '../language/i18n'
import {
  BackendError,
  type ToolResult,
  type TurnImage,
  type TurnRequest,
  type TurnResult
} from './model-backend'

export interface CompatibleEndpoint {
  provider: ProviderId
  /** Without the trailing slash, e.g. https://api.openai.com/v1. */
  baseUrl: string
  key: string | null
  models: TierModels
  /** Whether to send `reasoning_effort` at all. */
  sendEffort: boolean
}

/** Shows a run in the sidebar and lets it be stopped from there; returns "done". */
export interface JobTracker {
  track(job: Job, stop: () => void): () => void
}

type ContentPart =
  { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

interface AssistantToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
  /** Provider data that must travel back with the call (Gemini's thought signatures). */
  extra_content?: unknown
}

type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: AssistantToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

interface ChatChunk {
  model?: unknown
  usage?: ChatUsage | null
  error?: { code?: unknown; message?: unknown } | null
  choices?: Array<{
    delta?: { content?: unknown; tool_calls?: ToolCallDelta[] | null } | null
  } | null> | null
}

/** What one turn needs while it runs. */
interface Turn {
  endpoint: CompatibleEndpoint
  req: TurnRequest
  signal: AbortSignal
  /** The model name sent to the service. */
  model: string
  secrets: string[]
  messages: ChatMessage[]
  wroteText: boolean
  models: Set<string>
}

interface Round {
  text: string
  calls: JoinedCall[]
  usage?: ChatUsage
}

const MAX_ROUNDS = 12
const BODY_CAP = 4000
const PICTURES_NOTE = 'The picture(s) the tool returned:'

const imagePart = (img: TurnImage): ContentPart => ({
  type: 'image_url',
  image_url: { url: `data:${img.mediaType};base64,${img.base64}` }
})

const stopped = (): BackendError =>
  new BackendError('stopped', tMain('main.engine.backend.stopped'))

/** A conversation kept between turns, and the endpoint it was held with. */
interface Stored {
  provider: ProviderId
  baseUrl: string
  messages: ChatMessage[]
}

/** Only lesson (and practice) and setup turns are ever resumed; other jobs start afresh each time. */
const resumable = (job: Job): boolean => job.kind === 'lesson' || job.kind === 'setup'

const hasImages = (messages: readonly ChatMessage[]): boolean =>
  messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'))

/** fetch's failure for a redirect it was told not to follow (`redirect: 'error'`). */
export const isRefusedRedirect = (e: unknown): boolean => {
  const cause = e instanceof Error ? (e as Error & { cause?: unknown }).cause : undefined
  const texts = [e, cause].map((x) => (x instanceof Error ? x.message : String(x ?? '')))
  return texts.some((m) => /redirect/i.test(m))
}

export class OpenAiCompatibleBackend {
  private readonly fetch: typeof fetch
  private readonly jobs?: JobTracker
  private readonly newId: () => string
  private readonly keep: number
  /** Stored conversations (without the system prompt), least recently used first. */
  private readonly conversations = new Map<string, Stored>()
  /** Endpoint and model pairs that refused `reasoning_effort`. */
  private readonly noEffort = new Set<string>()

  constructor(
    opts: {
      fetch?: typeof fetch
      jobs?: JobTracker
      newId?: () => string
      /** How many conversations to keep (default 30). */
      keep?: number
    } = {}
  ) {
    this.fetch = opts.fetch ?? ((input, init) => fetch(input, init))
    this.jobs = opts.jobs
    this.newId = opts.newId ?? randomUUID
    this.keep = opts.keep ?? 30
  }

  async run(endpoint: CompatibleEndpoint, req: TurnRequest): Promise<TurnResult> {
    let earlier: ChatMessage[] = []
    if (req.resumeId !== null) {
      const held = this.conversations.get(req.resumeId)
      if (!held) throw new BackendError('resume-failed', 'No conversation found to resume.')
      // Another service's history (its picture parts, its own fields) is not this one's to carry
      // on: the turn runner replays the transcript instead.
      if (held.provider !== endpoint.provider || held.baseUrl !== endpoint.baseUrl)
        throw new BackendError('resume-failed', 'The conversation was held with another service.')
      earlier = held.messages
    }
    const sessionId = req.resumeId ?? this.newId()

    const ctl = new AbortController()
    const abort = (): void => ctl.abort()
    if (req.signal?.aborted) abort()
    req.signal?.addEventListener('abort', abort)
    let done: (() => void) | undefined

    // Everything after the job is listed is inside the try, so a failure anywhere takes it off.
    try {
      done = this.jobs?.track(req.job, abort)
      const turn: Turn = {
        endpoint,
        req,
        signal: ctl.signal,
        model: modelFor(endpoint.models, req.model),
        secrets: endpoint.key ? [endpoint.key] : [],
        messages: [
          { role: 'system', content: withOtherModelsNote(req.systemPrompt) },
          ...earlier,
          {
            role: 'user',
            content: req.images.length
              ? [{ type: 'text', text: req.text }, ...req.images.map(imagePart)]
              : req.text
          }
        ],
        wroteText: false,
        models: new Set()
      }

      const usages: ChatUsage[] = []
      for (let n = 1; n <= MAX_ROUNDS; n++) {
        const round = await this.round(turn)
        if (round.usage) usages.push(round.usage)
        turn.messages.push({
          role: 'assistant',
          // null only beside tool calls: strict services refuse an assistant message with neither
          content: round.text || (round.calls.length ? null : ''),
          ...(round.calls.length
            ? {
                tool_calls: round.calls.map((c) => ({
                  id: c.id,
                  type: 'function' as const,
                  function: { name: c.name, arguments: c.arguments },
                  ...(c.extra !== undefined ? { extra_content: c.extra } : {})
                }))
              }
            : {})
        })
        if (!round.calls.length) break
        const ended = await this.runTools(turn, round.calls)
        // A learner-facing tool ends the turn: no further request just to finish it.
        if (req.toolless || ended) break
      }

      if (resumable(req.job)) this.remember(sessionId, endpoint, turn.messages.slice(1))
      // How full the context is: the last round that reported usage.
      const last = usages.at(-1)
      // A new conversation's first request reads only the instructions, tools and first message.
      const base = req.resumeId === null ? usages[0]?.prompt_tokens : undefined
      return {
        sessionId,
        ...(usages.length ? { usage: sumChatUsage(usages) } : {}),
        ...(last
          ? { contextTokens: (last.prompt_tokens ?? 0) + (last.completion_tokens ?? 0) }
          : {}),
        ...(base ? { baseTokens: base } : {}),
        ...(turn.models.size ? { models: [...turn.models] } : {})
      }
    } catch (e) {
      if (ctl.signal.aborted) throw stopped()
      throw e
    } finally {
      req.signal?.removeEventListener('abort', abort)
      done?.()
    }
  }

  private remember(id: string, endpoint: CompatibleEndpoint, messages: ChatMessage[]): void {
    this.conversations.delete(id)
    this.conversations.set(id, { provider: endpoint.provider, baseUrl: endpoint.baseUrl, messages })
    while (this.conversations.size > this.keep) {
      const oldest = this.conversations.keys().next().value
      if (oldest === undefined) break
      this.conversations.delete(oldest)
    }
  }

  /** One request to the service, read to the end of its stream. */
  private async round(turn: Turn): Promise<Round> {
    if (turn.signal.aborted) throw stopped()
    const res = await this.open(turn, this.wantsEffort(turn))
    turn.req.onActivity?.()
    const out: Round = { text: '', calls: [] }
    const joiner = new ToolCallJoiner()
    const words = new WordsWatcher(turn.req.onWords)
    const reader = res.body?.getReader()
    if (!reader) throw this.notAStream(turn)

    const cancel = (): void => void reader.cancel().catch(() => undefined)
    turn.signal.addEventListener('abort', cancel)
    let streamEnded = false
    const sse = new SseLines()
    try {
      const decoder = new TextDecoder()
      let finished = false
      while (!finished) {
        let read: ReadableStreamReadResult<Uint8Array>
        try {
          read = await reader.read()
        } catch (e) {
          if (turn.signal.aborted) throw stopped()
          throw this.fault(turn, { kind: 'network' }, this.errorText(turn, e))
        }
        if (turn.signal.aborted) throw stopped()
        // Any bytes at all (reasoning, keep-alives, tool-call pieces) show the service is alive.
        turn.req.onActivity?.()
        const events = read.done
          ? [...sse.push(decoder.decode()), ...sse.end()]
          : sse.push(decoder.decode(read.value, { stream: true }))
        for (const data of events) {
          if (data === '[DONE]') {
            finished = true
            break
          }
          this.chunk(turn, data, out, joiner, words)
        }
        if (read.done) {
          streamEnded = true
          break
        }
      }
    } finally {
      turn.signal.removeEventListener('abort', cancel)
      // After [DONE], or when reading or handling a chunk failed: release the connection.
      if (!streamEnded) cancel()
    }
    // A page, or one whole JSON answer: whatever is there, it isn't the stream that was asked for.
    if (!sse.sawData) throw this.notAStream(turn)
    out.calls = joiner.calls()
    return out
  }

  private chunk(
    turn: Turn,
    data: string,
    out: Round,
    joiner: ToolCallJoiner,
    words: WordsWatcher
  ): void {
    let chunk: ChatChunk
    try {
      chunk = JSON.parse(data) as ChatChunk
    } catch {
      return // not JSON: a keep-alive or a service's own note
    }
    if (!chunk || typeof chunk !== 'object') return
    if (chunk.error) {
      const status = typeof chunk.error.code === 'number' ? chunk.error.code : 500
      const body = scrub(JSON.stringify({ error: chunk.error }), turn.secrets).slice(0, BODY_CAP)
      throw this.fault(turn, { kind: 'http', status, body }, body)
    }
    if (typeof chunk.model === 'string' && chunk.model) turn.models.add(chunk.model)
    if (chunk.usage) out.usage = chunk.usage
    for (const choice of chunk.choices ?? []) {
      const delta = choice?.delta
      if (typeof delta?.content === 'string' && delta.content) {
        if (!out.text && turn.wroteText) turn.req.onText('\n\n')
        turn.req.onText(delta.content)
        out.text += delta.content
        turn.wroteText = true
      }
      if (Array.isArray(delta?.tool_calls)) {
        joiner.add(delta.tool_calls)
        joiner.calls().forEach((c, i) => words.update(i, c.name, c.arguments))
      }
    }
  }

  private effortKey = (turn: Turn): string => `${turn.endpoint.baseUrl}\n${turn.model}`

  private wantsEffort(turn: Turn): boolean {
    return (
      turn.endpoint.sendEffort &&
      isEffort(turn.req.effort) &&
      !this.noEffort.has(this.effortKey(turn))
    )
  }

  /** Sends the request and returns a response that is ok, or throws what went wrong. */
  private async open(turn: Turn, withEffort: boolean): Promise<Response> {
    const { endpoint, req } = turn
    const body = {
      model: turn.model,
      messages: turn.messages,
      stream: true,
      stream_options: { include_usage: true },
      ...(req.toolless ? {} : { tools: chatTools(req.tools ?? LESSON_TOOLS) }),
      ...(withEffort ? { reasoning_effort: req.effort } : {})
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (endpoint.key) headers.Authorization = `Bearer ${endpoint.key}`

    let res: Response
    try {
      res = await this.fetch(`${endpoint.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        redirect: 'error',
        signal: turn.signal
      })
    } catch (e) {
      if (turn.signal.aborted) throw stopped()
      // A redirect is never followed (the key must stay with this address), but it is no network
      // fault either: most often an http:// address the service moves to https://.
      if (isRefusedRedirect(e))
        throw new BackendError(
          'other',
          this.errorText(turn, e),
          tMain('main.engine.errors.redirects', { address: endpoint.baseUrl })
        )
      throw this.fault(turn, { kind: 'network' }, this.errorText(turn, e))
    }
    if (res.ok) return res

    const raw = await res.text().catch(() => '')
    const text = scrub(raw, turn.secrets).slice(0, BODY_CAP)
    if (withEffort && rejectsEffort(res.status, text)) {
      this.noEffort.add(this.effortKey(turn))
      return this.open(turn, false)
    }
    throw this.fault(
      turn,
      { kind: 'http', status: res.status, body: text },
      `${res.status} ${text}`
    )
  }

  /** A 200 reply that isn't a stream of chat events (a login page, a proxy's page, plain JSON). */
  private notAStream(turn: Turn): BackendError {
    return new BackendError(
      'other',
      'The reply was not a stream of chat events.',
      tMain('main.engine.errors.wrong_address', { address: turn.endpoint.baseUrl })
    )
  }

  private errorText(turn: Turn, e: unknown): string {
    return scrub(e instanceof Error ? e.message : String(e), turn.secrets)
  }

  /** The error to throw: our case, the (scrubbed) detail, and his sentence. */
  private fault(turn: Turn, fault: ProviderFault, message: string): BackendError {
    const ctx: FaultContext = {
      provider: turn.endpoint.provider,
      address: turn.endpoint.baseUrl,
      model: turn.model,
      hadImages: hasImages(turn.messages)
    }
    const { code, shown } = describeFault(fault, ctx, tMain)
    return new BackendError(code, message, shown)
  }

  /**
   * Answers every call of a round, then shows the model any pictures the tools returned. True when
   * a call ended the turn (ToolResult.endTurn).
   */
  private async runTools(turn: Turn, calls: readonly JoinedCall[]): Promise<boolean> {
    const offered = new Set<string>(turn.req.toolless ? [] : (turn.req.tools ?? LESSON_TOOLS))
    const pictures: ContentPart[] = []
    let ended = false
    for (const call of calls) {
      const result = await this.answer(turn.req, call, offered, pictures)
      if (turn.signal.aborted) throw stopped()
      if (result.endTurn && !result.isError) ended = true
      turn.messages.push({ role: 'tool', tool_call_id: call.id, content: result.text })
    }
    if (pictures.length)
      turn.messages.push({
        role: 'user',
        content: [{ type: 'text', text: PICTURES_NOTE }, ...pictures]
      })
    return ended
  }

  private async answer(
    req: TurnRequest,
    call: JoinedCall,
    offered: ReadonlySet<string>,
    pictures: ContentPart[]
  ): Promise<ToolResult> {
    const refuse = (text: string): ToolResult => ({ text, isError: true })
    if (!offered.has(call.name)) return refuse(`Unknown tool: ${call.name}`)
    const name = call.name as ToolName
    const parsed = parseToolArgs(call.arguments)
    if (!parsed.ok)
      return refuse(`Invalid arguments for ${name}: the arguments are not valid JSON.`)
    const valid = validateToolArgs(name, tidyToolArgs(parsed.value))
    if (!valid.ok) return refuse(`Invalid arguments for ${name}: ${valid.error}`)
    const result = await req.onToolCall(name, valid.value)
    if (result.image) pictures.push(imagePart(result.image))
    return result
  }
}
