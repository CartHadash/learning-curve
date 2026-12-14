/**
 * Connects ChatGPT from Settings: runs the bundled `codex login` (Codex's own sign-in, which
 * opens the browser; the app never sees the password or tokens) and watches `codex login status`
 * until it says ChatGPT. The sign-in address the login prints stays in main: it carries the
 * OAuth state, so the window only learns that there is one (`hasUrl`) and asks main to open it.
 */
import type { ChatGptState, CodexLogin } from '../../core/ai/codex-events'
import type { LoginChild } from '../setup/sign-in'

export interface ChatGptConnectDeps {
  spawn: (file: string, args: string[], opts: { env: Record<string, string> }) => LoginChild
  /** Path of the bundled codex, or null when it can't be found. */
  codex: () => string | null
  env: () => Record<string, string>
  status: () => Promise<CodexLogin>
  now: () => number
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
  onState: (s: ChatGptState) => void
}

export const POLL_MS = 2_000
export const TIMEOUT_MS = 300_000
/** Output kept while looking for the address; the login prints little. */
const SEEN_MAX = 4_000

export class ChatGptConnect {
  private child: LoginChild | null = null
  private timer: unknown = null
  private startedAt = 0
  private polling = false
  private url: string | undefined
  private seen = ''
  /** The last sign-in this login saw, for a failure to report. */
  private login: CodexLogin = 'signed-out'

  constructor(private readonly deps: ChatGptConnectDeps) {}

  start(): void {
    if (this.child) return
    const d = this.deps
    const path = d.codex()
    if (!path) {
      d.onState({ step: 'status', login: 'missing' })
      return
    }
    let child: LoginChild
    try {
      child = d.spawn(path, ['login'], { env: d.env() })
    } catch {
      d.onState({ step: 'failed', reason: 'exited', login: this.login })
      return
    }
    this.child = child
    this.url = undefined
    this.seen = ''
    const onText = (chunk: Buffer | string): void => this.scan(child, String(chunk))
    child.stdout?.on('data', onText)
    child.stderr?.on('data', onText)
    // A pipe closing under us must never become a crash.
    for (const s of [child.stdin, child.stdout, child.stderr]) s?.on('error', () => undefined)
    this.startedAt = d.now()
    child.on('exit', () => void this.onExit(child))
    child.on('error', () => void this.onExit(child))
    this.timer = d.setInterval(() => void this.poll(child), POLL_MS)
    d.onState(this.waiting())
  }

  cancel(): void {
    const child = this.child
    if (!child) return
    this.finish(child)
    this.deps.onState({ step: 'failed', reason: 'cancelled', login: this.login })
  }

  /** A login still waiting (so a reloaded window keeps it), else one look at the status. */
  async check(): Promise<ChatGptState> {
    if (this.child) return this.waiting()
    return { step: 'status', login: await this.look() }
  }

  /** Whether a login is running (its own states then speak for the sign-in). */
  busy(): boolean {
    return this.child !== null
  }

  /** The sign-in address the running login printed, if any. */
  address(): string | undefined {
    return this.child ? this.url : undefined
  }

  private waiting(): ChatGptState {
    return { step: 'waiting', since: this.startedAt, hasUrl: this.url !== undefined }
  }

  private async look(): Promise<CodexLogin> {
    this.login = await this.deps.status()
    return this.login
  }

  private scan(child: LoginChild, text: string): void {
    if (this.child !== child || this.url) return
    this.seen = (this.seen + text).slice(-SEEN_MAX)
    const m = /https:\/\/\S+/.exec(this.seen)
    if (!m) return
    // A chunk may end mid-address: wait for whitespace after it unless the buffer is full.
    if (m.index + m[0].length === this.seen.length && this.seen.length < SEEN_MAX) return
    this.url = m[0]
    this.deps.onState(this.waiting())
  }

  /** Ends this login: stops the timer, kills the process, frees the slot. */
  private finish(child: LoginChild): void {
    if (this.child !== child) return
    this.child = null
    this.url = undefined
    if (this.timer !== null) this.deps.clearInterval(this.timer)
    this.timer = null
    child.kill()
  }

  private async poll(child: LoginChild): Promise<void> {
    if (this.child !== child || this.polling) return
    if (this.deps.now() - this.startedAt >= TIMEOUT_MS) {
      this.finish(child)
      this.deps.onState({ step: 'failed', reason: 'timed-out', login: this.login })
      return
    }
    this.polling = true
    try {
      const login = await this.look()
      if (login === 'chatgpt' && this.child === child) {
        this.finish(child)
        this.deps.onState({ step: 'status', login })
      }
    } catch {
      // A failed look is just "not yet"; the next tick tries again.
    } finally {
      this.polling = false
    }
  }

  private async onExit(child: LoginChild): Promise<void> {
    if (this.child !== child) return
    // The login may exit by itself right after a good sign-in, so look once more.
    let login: CodexLogin
    try {
      login = await this.look()
    } catch {
      login = this.login
    }
    if (this.child !== child) return
    this.finish(child)
    if (login === 'chatgpt') this.deps.onState({ step: 'status', login })
    else this.deps.onState({ step: 'failed', reason: 'exited', login })
  }
}
