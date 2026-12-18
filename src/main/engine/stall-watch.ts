/**
 * Notices a turn whose AI has gone quiet for good. No backend has a time limit of its own, so a
 * hung server, a stalled local model or a Mac that slept mid-answer would leave "Thinking…" on
 * screen forever. The turn runner starts a watch around each model run; every sign of life from
 * the backend (streamed text, thinking, a tool call, any raw event) resets it, and a run that has
 * been silent for longer than its limit is stopped and failed like any other backend error.
 *
 * Silence is measured on the wall clock (Date.now), not by counting timer ticks: timers pause while
 * the Mac sleeps, so the first tick after waking sees the whole gap and stops the run at once.
 */
import { CATALOGUE, type ProviderId } from '../../core/ai/catalogue'

/** Claude and ChatGPT stream something (text, thinking, tool calls) every few seconds. */
export const STALL_LIMIT_MS = 3 * 60_000
/**
 * OpenAI-compatible services, local models above all, can read a long lesson for minutes before
 * their first word, and send nothing meanwhile.
 */
export const SLOW_STALL_LIMIT_MS = 6 * 60_000
/** How often the watch looks at the clock. */
const TICK_MS = 5_000

/** The silence a run with this provider may keep before it counts as stuck. */
export function stallLimitFor(id: ProviderId): number {
  // ChatGPT (Codex) sends nothing while it reasons, which at high effort can take minutes.
  return CATALOGUE[id].kind === 'sdk' ? STALL_LIMIT_MS : SLOW_STALL_LIMIT_MS
}

export class StallWatch {
  private last = 0
  private timer: ReturnType<typeof setInterval> | null = null
  /** Tool calls the app is answering now: that time is the app's own, never the AI's silence. */
  private busy = 0
  /** Set once the watch has fired. */
  stalled = false

  constructor(
    private readonly o: {
      limitMs: number
      onStall: () => void
      now?: () => number
      tickMs?: number
    }
  ) {}

  private now(): number {
    return (this.o.now ?? Date.now)()
  }

  start(): void {
    this.stop()
    this.last = this.now()
    this.timer = setInterval(() => this.tick(), this.o.tickMs ?? TICK_MS)
    // The watch alone must never keep the app's process alive.
    ;(this.timer as { unref?: () => void }).unref?.()
  }

  /** Something arrived from the backend. */
  touch(): void {
    this.last = this.now()
  }

  /** The app starts answering a tool call. */
  begin(): void {
    this.busy++
    this.touch()
  }

  /** The app has answered a tool call: the model's own time starts again. */
  end(): void {
    this.busy = Math.max(0, this.busy - 1)
    this.touch()
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  private tick(): void {
    if (this.busy > 0) return
    if (this.now() - this.last < this.o.limitMs) return
    this.stalled = true
    this.stop()
    this.o.onStall()
  }
}
