/**
 * Runs teacher turns through OpenAI's Codex on the learner's own ChatGPT sign-in. Each run gets a
 * locked-down thread (read-only sandbox, no approvals, no web search, his other MCP servers off),
 * an environment built from scratch, a fresh temporary folder for pictures, and the lesson tools
 * served only to it on 127.0.0.1. A run that reaches for anything else is stopped at once, and
 * every way out closes the server, removes the folder and takes the job off the sidebar.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { withOtherModelsNote } from '../../core/ai/other-models-note'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CodexOptions } from '@openai/codex-sdk'
import {
  THREAD_LOCKDOWN,
  codexConfig,
  codexEnv,
  codexHome,
  mcpServerNames
} from '../../core/ai/codex-config'
import { codexUsage, forbidden, type CodexEvent, type CodexLogin } from '../../core/ai/codex-events'
import { modelFor, type TierModels } from '../../core/ai/providers'
import { LESSON_TOOLS } from '../../core/engine/tool-schemas'
import { isEffort } from '../../core/lesson/lesson-options'
import type { TokenTotals } from '../../core/usage/sum'
import { startLessonMcpServer, type LessonMcpServer } from '../ai/lesson-mcp-server'
import { tMain } from '../language/i18n'
import { codexFailure } from './codex-errors'
import { BackendError, type TurnImage, type TurnRequest, type TurnResult } from './model-backend'
import type { JobTracker } from './openai-compatible-backend'

export type CodexInput =
  string | Array<{ type: 'text'; text: string } | { type: 'local_image'; path: string }>

export interface CodexThreadLike {
  readonly id: string | null
  runStreamed(
    input: CodexInput,
    opts: { signal: AbortSignal }
  ): Promise<{ events: AsyncIterable<CodexEvent> }>
}

export interface CodexLike {
  startThread(o: Record<string, unknown>): CodexThreadLike
  resumeThread(id: string, o: Record<string, unknown>): CodexThreadLike
}

type CreateOptions = {
  codexPathOverride?: string
  env: Record<string, string>
  config: Record<string, unknown>
}

export interface CodexDeps {
  /** How Codex is signed in (`codex login status`, read in main); null when that look timed out. */
  status: () => Promise<CodexLogin | null>
  /** The bundled `codex` program, or undefined to let the SDK find its own. */
  codexPath: () => string | undefined
  /** The app's environment: only PATH is taken from it. */
  baseEnv: () => Readonly<Record<string, string | undefined>>
  home: () => string
  /** The app's data folder; Codex keeps its own folder inside it (CODEX_HOME). */
  userData: () => string
  /** The text of `<CODEX_HOME>/config.toml`, or null when there is none or it can't be read. */
  readConfig: () => string | null
  jobs?: JobTracker
  create?: (o: CreateOptions) => CodexLike
  startServer?: typeof startLessonMcpServer
  makeDir?: () => Promise<string>
  removeDir?: (dir: string) => Promise<void>
  /** Makes Codex's own folder (CODEX_HOME) if it isn't there yet: by default only he can open it. */
  makeHome?: (dir: string) => Promise<void>
}

const EXTENSIONS: Record<TurnImage['mediaType'], string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
}

const engine = 'main.engine.errors.'

/** The SDK is an ES module only: it is loaded when the first real run needs it. */
async function sdkCreate(): Promise<(o: CreateOptions) => CodexLike> {
  const { Codex } = await import('@openai/codex-sdk')
  return (o) => new Codex(o as CodexOptions) as unknown as CodexLike
}

/** Why a run can't start on this sign-in, or null when it is ChatGPT. */
function signInError(login: CodexLogin): BackendError | null {
  if (login === 'chatgpt') return null
  const [code, key] =
    login === 'signed-out'
      ? (['signed-out', 'chatgpt_signed_out'] as const)
      : login === 'api-key'
        ? (['key-refused', 'chatgpt_api_key'] as const)
        : (['other', 'chatgpt_missing'] as const)
  const shown = tMain(`${engine}${key}`)
  return new BackendError(code, shown, shown)
}

/** Runs a cleanup step, ignoring its failure: the run's own outcome matters more. */
async function quietly(step: () => unknown): Promise<void> {
  try {
    await step()
  } catch {
    // nothing more to do
  }
}

export class CodexBackend {
  constructor(private readonly deps: CodexDeps) {}

  async run(models: TierModels, req: TurnRequest): Promise<TurnResult> {
    const ctl = new AbortController()
    let userStopped = false
    const stop = (): void => {
      userStopped = true
      ctl.abort()
    }
    const stopped = (): BackendError =>
      new BackendError('stopped', tMain('main.engine.backend.stopped'))
    let done: (() => void) | undefined
    let dir: string | undefined
    let server: LessonMcpServer | undefined
    /** A failure this run raised on purpose while aborting Codex: it wins over the abort. */
    let ownError: BackendError | undefined
    /** Codex has been asked to run, and nothing of the turn has arrived yet. */
    let streaming = false
    let sawItem = false

    try {
      // In the sidebar before the sign-in look (up to its timeout), so Stop shows at once.
      done = this.deps.jobs?.track(req.job, stop)
      if (req.signal?.aborted) stop()
      req.signal?.addEventListener('abort', stop)

      // A look that timed out tells nothing: the run goes ahead, and Codex says if it's signed out.
      const login = await this.deps.status()
      const refused = login === null ? null : signInError(login)
      if (userStopped) throw stopped()
      if (refused) throw refused

      dir = await (this.deps.makeDir ?? (() => mkdtemp(join(tmpdir(), 'lc-codex-'))))()
      const pictures: string[] = []
      for (const [i, img] of req.images.entries()) {
        const path = join(dir, `image-${i + 1}.${EXTENSIONS[img.mediaType]}`)
        await writeFile(path, Buffer.from(img.base64, 'base64'))
        pictures.push(path)
      }
      if (!req.toolless)
        server = await (this.deps.startServer ?? startLessonMcpServer)({
          tools: req.tools ?? LESSON_TOOLS,
          onToolCall: req.onToolCall
        }).catch((e: unknown) => {
          throw new BackendError(
            'other',
            e instanceof Error ? e.message : String(e),
            tMain(`${engine}chatgpt_tools_failed`)
          )
        })
      if (userStopped) throw stopped()

      const { config, server: ours } = codexConfig({
        instructions: withOtherModelsNote(req.systemPrompt),
        tools: server ? { url: server.url } : null,
        theirs: mcpServerNames(this.theirConfig() ?? '')
      })
      const codexPath = this.deps.codexPath()
      const create = this.deps.create ?? (await sdkCreate())
      // Codex refuses a CODEX_HOME that doesn't exist: make it here, not only on the sign-in path.
      const userData = this.deps.userData()
      await (
        this.deps.makeHome ??
        (async (d: string) => {
          await mkdir(d, { recursive: true, mode: 0o700 })
        })
      )(codexHome(userData))
      const codex = create({
        ...(codexPath ? { codexPathOverride: codexPath } : {}),
        env: codexEnv(this.deps.baseEnv(), this.deps.home(), userData, server?.token),
        config
      })

      const model = modelFor(models, req.model)
      const opts: Record<string, unknown> = {
        ...THREAD_LOCKDOWN,
        workingDirectory: dir,
        ...(model.trim() ? { model } : {}),
        ...(isEffort(req.effort) ? { modelReasoningEffort: req.effort } : {})
      }
      const thread =
        req.resumeId !== null ? codex.resumeThread(req.resumeId, opts) : codex.startThread(opts)
      const input: CodexInput = pictures.length
        ? [
            { type: 'text', text: req.text },
            ...pictures.map((path) => ({ type: 'local_image' as const, path }))
          ]
        : req.text

      let sessionId: string | null = null
      let usage: TokenTotals | undefined
      let contextTokens: number | undefined
      let wrote = false
      const abortWith = (e: BackendError): BackendError => {
        ownError = e
        ctl.abort()
        return e
      }

      streaming = true
      const { events } = await thread.runStreamed(input, { signal: ctl.signal })
      for await (const ev of events) {
        if (userStopped) throw stopped()
        // Any event (reasoning, a tool call starting or ending, an update) is a sign of life.
        req.onActivity?.()
        const broke = forbidden(ev, ours)
        if (broke !== null)
          throw abortWith(
            new BackendError('other', `codex used ${broke}`, tMain(`${engine}codex_forbidden`))
          )
        switch (ev.type) {
          case 'thread.started':
            // Another thread means Codex started afresh without the lesson's history: stop and
            // let the turn runner replay the transcript instead of teaching from nothing.
            if (req.resumeId !== null && ev.thread_id !== req.resumeId)
              throw abortWith(
                new BackendError(
                  'resume-failed',
                  `codex started thread ${ev.thread_id} instead of resuming ${req.resumeId}`
                )
              )
            sessionId = ev.thread_id
            break
          case 'item.started':
          case 'item.updated':
          case 'item.completed':
            sawItem = true
            if (ev.type === 'item.completed' && ev.item.type === 'agent_message' && ev.item.text) {
              if (wrote) req.onText('\n\n')
              req.onText(ev.item.text)
              wrote = true
            }
            break
          case 'turn.completed': {
            const add = codexUsage(ev.usage)
            usage = usage
              ? {
                  input: usage.input + add.input,
                  cacheRead: usage.cacheRead + add.cacheRead,
                  cacheWrite: usage.cacheWrite + add.cacheWrite,
                  output: usage.output + add.output
                }
              : add
            contextTokens = (ev.usage?.input_tokens ?? 0) + (ev.usage?.output_tokens ?? 0)
            break
          }
          case 'turn.failed':
            throw codexFailure(new Error(ev.error?.message ?? ''))
          case 'error':
            throw codexFailure(new Error(ev.message ?? ''))
        }
      }
      if (userStopped) throw stopped()

      const id = sessionId ?? thread.id
      if (!id)
        throw new BackendError(
          'other',
          'codex ended without a thread id',
          tMain(`${engine}chatgpt_no_result`)
        )
      return {
        sessionId: id,
        ...(usage ? { usage } : {}),
        ...(contextTokens !== undefined ? { contextTokens } : {}),
        models: [model.trim() ? model : 'chatgpt']
      }
    } catch (e) {
      if (ownError) throw ownError
      if (userStopped) throw stopped()
      const err = codexFailure(e)
      // A resumed thread that fails before anything of the turn arrives (Codex: "No saved session
      // found with ID …", or an exit) is a resume problem: the transcript is replayed instead.
      // A limit stays a limit, since a replay would hit it too.
      if (req.resumeId !== null && streaming && !sawItem && err.code !== 'quota')
        throw new BackendError('resume-failed', err.message)
      throw err
    } finally {
      req.signal?.removeEventListener('abort', stop)
      const open = server
      if (open) await quietly(() => open.close())
      if (dir !== undefined) {
        const gone = dir
        await quietly(() =>
          (this.deps.removeDir ?? ((d) => rm(d, { recursive: true, force: true })))(gone)
        )
      }
      await quietly(() => done?.())
    }
  }

  private theirConfig(): string | null {
    try {
      return this.deps.readConfig()
    } catch {
      return null
    }
  }
}
