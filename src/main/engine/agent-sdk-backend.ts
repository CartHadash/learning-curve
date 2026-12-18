/**
 * Runs teacher turns through the Claude Agent SDK on the Claude Code login (Pro plan), with the
 * Claude Code installed on his Mac.
 * Option names and behaviour were verified in spike/agent-sdk-spike.ts (docs/spike-agent-sdk.md).
 * Isolation: no user/project settings, no built-in tools, only our lesson tools (none at all for a
 * toolless request such as a side question).
 */
import { toPlanUsage, type PlanUsage } from '../../core/usage/usage'
import {
  createSdkMcpServer,
  query,
  tool,
  type HookCallback,
  type Options,
  type SDKUserMessage,
  type SpawnOptions
} from '@anthropic-ai/claude-agent-sdk'
import type { ChildProcess } from 'node:child_process'
import type { ZodRawShape } from 'zod'
import { isEffort } from '../../core/lesson/lesson-options'
import { claudeEnv } from './claude-path'
import { BackendError, type ModelBackend, type TurnRequest, type TurnResult } from './model-backend'
import {
  LESSON_TOOLS,
  TOOL_DESCRIPTIONS,
  TOOL_SHAPES,
  type ToolName
} from '../../core/engine/tool-schemas'
import { sumUsage, type MessageUsage } from '../../core/usage/sum'
import { classifyError } from '../../core/engine/errors'
import { providerVars } from '../../core/ai/provider-errors'
import type { ProcessRegistry } from '../processes/process-registry'
import { tMain } from '../language/i18n'
import { toolContent } from './lesson-tools'
import { WordsWatcher } from '../../core/engine/partial-words'

/** The registry's part the backend needs: start Claude for a job, and tell a Stop from a fault. */
export type ClaudeSpawner = Pick<ProcessRegistry, 'spawn' | 'stopped'> &
  Partial<Pick<ProcessRegistry, 'stderrTail'>>

const SERVER = 'lc'
/** The names Claude Code knows our tools by, for a turn offering these tools. */
export function allowedTools(tools: ToolName[]): string[] {
  return tools.map((n) => `mcp__${SERVER}__${n}`)
}

/**
 * What every call is cut off from: his settings, CLAUDE.md files, hooks and plugins, Claude Code's
 * built-in tools, and every MCP server we don't pass in ourselves. strictMcpConfig matters most:
 * without it Claude Code loads his claude.ai connectors (Notion, Canva, Drive…) into each call,
 * hundreds of tool definitions that cost about 340k cached tokens per call (found 2026-11-18).
 */
export const ISOLATION: Pick<Options, 'settingSources' | 'tools' | 'strictMcpConfig'> = {
  settingSources: [],
  tools: [],
  strictMcpConfig: true
}

/**
 * The environment for Claude Code, with no claude.ai connectors: the short list of variables in
 * claudeEnv, never all of the app's. An inherited API key never passes; the only key it ever gets
 * is the one he typed into Settings (`apiKey`).
 */
export function isolatedEnv(
  base: Record<string, string | undefined>,
  appVersion: string,
  /** The Trial's own Claude login folder; null for his app, which keeps Claude's usual one. */
  configDir: string | null = null,
  /** His Anthropic key from Settings › AI model; null runs on his Claude Code login. */
  apiKey: string | null = null
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...claudeEnv(base, configDir),
    CLAUDE_AGENT_SDK_CLIENT_APP: `learning-curve/${appVersion}`,
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false'
  }
  if (apiKey) env.ANTHROPIC_API_KEY = apiKey
  return env
}

/**
 * The note Claude Code keeps in the conversation when a turn is ended after a tool (it reads
 * "… hook stopped continuation: <this>"), so the next turn finds nothing that looks like a fault.
 */
export const TURN_OVER = "Your turn ends here; the learner's reply comes next."

/**
 * Ends the run right after a tool whose result asked for it (ToolResult.endTurn), so Claude Code
 * makes no further model call that would only re-read the whole lesson to write text nobody sees.
 * Checked with the installed Claude Code on 2026-12-15: the run ends as a success (terminal reason
 * hook_stopped) and the resumed conversation carries on normally.
 */
export function endTurnHook(shouldEnd: () => boolean): HookCallback {
  return async () => (shouldEnd() ? { continue: false, stopReason: TURN_OVER } : {})
}

export class AgentSdkBackend implements ModelBackend {
  constructor(
    private readonly opts: {
      cwd: string
      appVersion: string
      /** The Trial's own Claude login folder (null: his usual login). */
      claudeConfigDir?: string | null
      /** Starts each Claude in its own process group and records it (see ProcessRegistry). */
      registry?: ClaudeSpawner
      /** The SDK's query(); tests pass a stand-in. */
      query?: typeof query
      /** His plan's usage, whenever the SDK reports it (study tools design §3). */
      onRateLimit?: (u: PlanUsage) => void
      /** The Anthropic key typed into Settings, read for each run (absent: his login). */
      apiKey?: () => string | null
      /**
       * Where the Claude Code installed on his Mac is, looked up for each run (the app carries no
       * copy of its own). Null: not installed, and the run stops with how to install it.
       */
      claudePath?: () => Promise<string | null>
    }
  ) {}

  async runTurn(req: TurnRequest): Promise<TurnResult> {
    // A backend made for his key never falls back to his login when the key has gone.
    const apiKey = this.opts.apiKey ? this.opts.apiKey() : null
    if (this.opts.apiKey && !apiKey)
      throw new BackendError(
        'key-refused',
        'no saved key',
        tMain('main.engine.errors.key_missing', providerVars('claude-key', tMain))
      )

    const claudePath = this.opts.claudePath ? await this.opts.claudePath() : undefined
    if (claudePath === null)
      throw new BackendError(
        'other',
        'claude not found',
        tMain('main.engine.errors.claude_missing')
      )

    /** A tool call in this run asked for the turn to end (see endTurnHook). */
    let ended = false
    const server = createSdkMcpServer({
      name: SERVER,
      tools: (req.tools ?? LESSON_TOOLS).map((name) =>
        tool(name, TOOL_DESCRIPTIONS[name], TOOL_SHAPES[name] as ZodRawShape, async (args) => {
          const result = await req.onToolCall(name, args)
          if (result.endTurn && !result.isError) ended = true
          return toolContent(result)
        })
      )
    })

    const env = isolatedEnv(
      process.env,
      this.opts.appVersion,
      this.opts.claudeConfigDir ?? null,
      apiKey
    )

    const abortController = new AbortController()
    req.signal?.addEventListener('abort', () => abortController.abort())

    const prompt: string | AsyncIterable<SDKUserMessage> = req.images.length
      ? (async function* (): AsyncIterable<SDKUserMessage> {
          yield {
            type: 'user',
            parent_tool_use_id: null,
            message: {
              role: 'user',
              content: [
                ...req.images.map((img) => ({
                  type: 'image' as const,
                  source: { type: 'base64' as const, media_type: img.mediaType, data: img.base64 }
                })),
                { type: 'text' as const, text: req.text }
              ]
            }
          }
        })()
      : req.text

    const { registry } = this.opts
    let child: ChildProcess | undefined
    const wasStopped = (): boolean => !!child && !!registry?.stopped(child)
    let sessionId: string | null = null
    let sdkError: string | undefined
    let wroteText = false
    let streaming = false
    // How full the context was at Claude's last reply, and the window it has.
    let contextTokens: number | undefined
    let baseTokens: number | undefined
    let contextWindow: number | undefined
    // The input of each tool call in the reply being streamed, by its block's index.
    const inputs = new Map<number, { tool: string; json: string }>()
    const words = new WordsWatcher(req.onWords)
    const reported: Array<{ id: string; usage: MessageUsage }> = []
    /** Each streamed reply's final output tokens, by message id. */
    const finalOutput = new Map<string, number>()
    let streamedId: string | undefined
    const models = new Set<string>()

    try {
      for await (const m of (this.opts.query ?? query)({
        prompt,
        options: {
          model: req.model,
          ...(isEffort(req.effort) ? { effort: req.effort } : {}),
          systemPrompt: req.systemPrompt,
          ...ISOLATION,
          ...(req.toolless
            ? { maxTurns: 1 }
            : {
                mcpServers: { [SERVER]: server },
                allowedTools: allowedTools(req.tools ?? LESSON_TOOLS),
                maxTurns: 12,
                // Passed in code, so it works with no settings files loaded (ISOLATION).
                hooks: { PostToolUse: [{ hooks: [endTurnHook(() => ended)] }] }
              }),
          includePartialMessages: true,
          cwd: this.opts.cwd,
          env,
          // His own Claude Code. The lesson tools run in this process (createSdkMcpServer), so the
          // classic command-line delivery works with any Claude Code version.
          ...(claudePath
            ? { pathToClaudeCodeExecutable: claudePath, mcpServersDelivery: 'argv' as const }
            : {}),
          abortController,
          ...(registry
            ? {
                spawnClaudeCodeProcess: (o: SpawnOptions) => {
                  const spawned = registry.spawn(req.job, o)
                  child = spawned
                  return spawned
                }
              }
            : {}),
          ...(req.resumeId ? { resume: req.resumeId } : {})
        }
      })) {
        // Every message counts as a sign of life, thinking deltas and retry notices included.
        req.onActivity?.()
        if (m.type === 'stream_event') {
          streaming = true
          const ev = m.event
          // The assistant message carries the usage from the start of the reply, when only a
          // token or two is written; the final output count comes in the reply's message_delta.
          if (ev.type === 'message_start') {
            streamedId = ev.message.id
            inputs.clear()
            words.reset()
          }
          if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use')
            inputs.set(ev.index, {
              tool: ev.content_block.name.replace(`mcp__${SERVER}__`, ''),
              json: ''
            })
          if (ev.type === 'content_block_delta' && ev.delta.type === 'input_json_delta') {
            const call = inputs.get(ev.index)
            if (call) {
              call.json += ev.delta.partial_json
              words.update(ev.index, call.tool, call.json)
            }
          }
          if (ev.type === 'message_delta' && streamedId && ev.usage?.output_tokens)
            finalOutput.set(streamedId, ev.usage.output_tokens)
          if (ev.type === 'content_block_start' && ev.content_block.type === 'text' && wroteText)
            req.onText('\n\n')
          if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
            req.onText(ev.delta.text)
            wroteText = true
          }
        } else if (m.type === 'rate_limit_event') {
          const u = toPlanUsage(m.rate_limit_info)
          if (u) this.opts.onRateLimit?.(u)
        } else if (m.type === 'assistant') {
          const used = m.message.usage as
            | {
                input_tokens?: number
                output_tokens?: number
                cache_read_input_tokens?: number | null
                cache_creation_input_tokens?: number | null
              }
            | undefined
          if (used) reported.push({ id: m.message.id, usage: used })
          if (m.message.model && !m.message.model.startsWith('<')) models.add(m.message.model)
          if (used) {
            const read =
              (used.input_tokens ?? 0) +
              (used.cache_read_input_tokens ?? 0) +
              (used.cache_creation_input_tokens ?? 0)
            contextTokens = read + (used.output_tokens ?? 0)
            // A new conversation's first call reads only the instructions, tools and first message.
            if (!req.resumeId && baseTokens === undefined && read > 0) baseTokens = read
          }
          if (m.error) {
            sdkError = m.error
            continue // a synthetic error message: never show its text as teaching
          }
          if (!streaming)
            for (const b of m.message.content)
              if (b.type === 'text') {
                if (wroteText) req.onText('\n\n')
                req.onText(b.text)
                wroteText = true
              }
        } else if (m.type === 'result') {
          sessionId = m.session_id
          const windows = Object.values(m.modelUsage ?? {})
            .map((u) => u.contextWindow)
            .filter((w) => typeof w === 'number' && w > 0)
          if (windows.length) contextWindow = Math.max(...windows)
          if (m.subtype !== 'success' || m.is_error || sdkError) {
            const detail = 'errors' in m && m.errors?.length ? m.errors.join('; ') : m.subtype
            // Used up its rounds of tool calls without finishing: a plain sentence, not "error_max_turns".
            if (m.subtype === 'error_max_turns' && !sdkError)
              throw new BackendError('other', detail, tMain('main.engine.errors.max_turns'))
            throw new BackendError(classifyError({ sdkError, message: detail }), detail)
          }
        }
      }
    } catch (e) {
      if (wasStopped()) throw new BackendError('stopped', tMain('main.engine.backend.stopped'))
      if (e instanceof BackendError) throw e
      // The SDK says only "exited with code 1"; what Claude printed says why.
      const printed = child ? (registry?.stderrTail?.(child) ?? '').trim() : ''
      const message = `${e instanceof Error ? e.message : String(e)}${printed ? ` (${printed.slice(-500)})` : ''}`
      throw new BackendError(classifyError({ sdkError, message }), message)
    }

    if (!sessionId)
      throw wasStopped()
        ? new BackendError('stopped', tMain('main.engine.backend.stopped'))
        : new BackendError('other', tMain('main.engine.backend.no_result'))
    return {
      sessionId,
      ...(contextTokens ? { contextTokens } : {}),
      ...(baseTokens ? { baseTokens } : {}),
      ...(contextWindow ? { contextWindow } : {}),
      ...(reported.length ? { usage: sumUsage(withFinalOutput(reported, finalOutput)) } : {}),
      ...(models.size ? { models: [...models] } : {})
    }
  }
}

/** Each reply's usage with its final output count from the stream, where one came. */
export function withFinalOutput(
  reported: Array<{ id: string; usage: MessageUsage }>,
  finalOutput: ReadonlyMap<string, number>
): Array<{ id: string; usage: MessageUsage }> {
  return reported.map((r) => {
    const final = finalOutput.get(r.id)
    return final && final > (r.usage.output_tokens ?? 0)
      ? { id: r.id, usage: { ...r.usage, output_tokens: final } }
      : r
  })
}
