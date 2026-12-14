/**
 * Signs in to Claude from inside the app: runs the installed `claude auth login --claudeai`
 * (which opens the browser) and watches `claude auth status` until it says signed in.
 */
import { isFreePlan, type SignInState } from '../../core/setup/sign-in-plan'
import type { ClaudeStatus } from '../../core/types'

export type { SignInState }

/** The slice of a child process the login needs (a ChildProcess fits). */
/** The slice of a readable stream the login output needs. */
interface Readable {
  on(event: 'data', cb: (chunk: Buffer | string) => void): unknown
  on(event: 'error', cb: (err: Error) => void): unknown
}

export interface LoginChild {
  kill(): unknown
  stdin: { write(s: string): unknown; on(event: 'error', cb: (err: Error) => void): unknown } | null
  stdout: Readable | null
  stderr: Readable | null
  on(event: 'exit', cb: (code: number | null) => void): unknown
  on(event: 'error', cb: (err: Error) => void): unknown
}

export interface SignInDeps {
  spawn: (file: string, args: string[], opts: { env: NodeJS.ProcessEnv }) => LoginChild
  /** Path of the claude to run. */
  claude: () => string
  env: () => NodeJS.ProcessEnv
  status: () => Promise<ClaudeStatus>
  now: () => number
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
  onState: (s: SignInState) => void
}

export const POLL_MS = 2_000
export const TIMEOUT_MS = 300_000

/** What a status means for sign-in, or null while still signed out. */
function settled(s: ClaudeStatus): SignInState | null {
  if (!s.loggedIn) return null
  return isFreePlan(s.plan) ? { step: 'free-plan' } : { step: 'signed-in', email: s.email ?? null }
}

export class SignIn {
  private child: LoginChild | null = null
  private timer: unknown = null
  private startedAt = 0
  private polling = false
  private exited = false
  private url: string | undefined
  private seen = ''

  constructor(private readonly deps: SignInDeps) {}

  start(): void {
    if (this.child) return
    const d = this.deps
    let child: LoginChild
    try {
      child = d.spawn(d.claude(), ['auth', 'login', '--claudeai'], { env: d.env() })
    } catch {
      d.onState({ step: 'failed', reason: 'exited' })
      return
    }
    this.child = child
    this.exited = false
    this.url = undefined
    this.seen = ''
    // The login prints where to sign in; keep the first address in case the browser did not open.
    const onText = (chunk: Buffer | string): void => this.scan(child, String(chunk))
    child.stdout?.on('data', onText)
    child.stderr?.on('data', onText)
    // A pipe closing under us (EPIPE after the process exits) must never become a crash.
    for (const s of [child.stdin, child.stdout, child.stderr]) s?.on('error', () => undefined)
    this.startedAt = d.now()
    child.on('exit', () => {
      this.exited = true
      void this.onExit(child)
    })
    child.on('error', () => void this.onExit(child))
    this.timer = d.setInterval(() => void this.poll(child), POLL_MS)
    d.onState({ step: 'waiting', since: this.startedAt })
  }

  cancel(): void {
    const child = this.child
    if (!child) return
    this.finish(child)
    this.deps.onState({ step: 'failed', reason: 'cancelled' })
  }

  /** Types the code the browser page shows into the login, for when it asks "Paste code here". */
  sendCode(code: string): void {
    if (this.exited) return
    this.child?.stdin?.write(`${code}\n`)
  }

  private scan(child: LoginChild, text: string): void {
    if (this.child !== child || this.url) return
    this.seen = (this.seen + text).slice(-2000)
    const m = /https:\/\/\S+/.exec(this.seen)
    if (!m) return
    // A chunk may end mid-address; wait for whitespace after it unless the buffer is long.
    if (m.index + m[0].length === this.seen.length && !/\s$/.test(text) && text.length < 2000) {
      return
    }
    this.url = m[0]
    this.deps.onState({ step: 'waiting', since: this.startedAt, url: this.url })
  }

  /**
   * Where sign-in stands now: a login still waiting for the browser (with its address, once
   * printed), so a window reloaded mid-login keeps it; otherwise one look at the status.
   */
  async check(): Promise<SignInState> {
    if (this.child)
      return { step: 'waiting', since: this.startedAt, ...(this.url ? { url: this.url } : {}) }
    return settled(await this.deps.status()) ?? { step: 'idle' }
  }

  /** The sign-in address the running login printed, if any. */
  address(): string | undefined {
    return this.child ? this.url : undefined
  }

  /** Ends this login: stops the timer, kills the process, frees the slot. */
  private finish(child: LoginChild): void {
    if (this.child !== child) return
    this.child = null
    if (this.timer !== null) this.deps.clearInterval(this.timer)
    this.timer = null
    child.kill()
  }

  private async poll(child: LoginChild): Promise<void> {
    if (this.child !== child || this.polling) return
    if (this.deps.now() - this.startedAt >= TIMEOUT_MS) {
      this.finish(child)
      this.deps.onState({ step: 'failed', reason: 'timed-out' })
      return
    }
    this.polling = true
    try {
      const done = settled(await this.deps.status())
      if (done && this.child === child) {
        this.finish(child)
        this.deps.onState(done)
      }
    } catch {
      // A failed look is just "not yet"; the next tick tries again.
    } finally {
      this.polling = false
    }
  }

  private async onExit(child: LoginChild): Promise<void> {
    if (this.child !== child) return
    // The process may exit by itself right after a good login, so look once more.
    let done: SignInState | null
    try {
      done = settled(await this.deps.status())
    } catch {
      done = null
    }
    if (this.child !== child) return
    this.finish(child)
    if (done) this.deps.onState(done)
    else this.deps.onState({ step: 'failed', reason: 'exited' })
  }
}
