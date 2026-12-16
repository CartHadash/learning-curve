/**
 * Apple's on-device model in the labeller slot: runs the helper (native/label, built to
 * resources/bin/lc-label) with JSON on stdin and JSON on stdout. Nothing leaves the Mac and
 * nothing is paid. When Apple Intelligence is off, or the helper fails, times out or labels
 * nothing, the batch goes to the fallback (the paid labeller) instead.
 */
import { spawn } from 'node:child_process'
import { SNIPPET_MAX, type LabelItem, type TopicRef } from '../../core/pipeline/labels'
import { PaidNotAllowed, type Labeller, type Labelled } from './labeller'

/** Runs the helper with `args`, writes `input` to its stdin and gives back its stdout. */
export type HelperRun = (
  args: string[],
  input: string,
  timeoutMs: number,
  signal?: AbortSignal
) => Promise<string>

/** Spawns `bin`; fails on a non-zero exit, a timeout or an abort (the helper is killed then). */
export function helperRun(bin: string): HelperRun {
  return (args, input, timeoutMs, signal) =>
    new Promise((resolve, reject) => {
      signal?.throwIfAborted()
      const child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'ignore'] })
      let out = ''
      let done = false
      const finish = (err: Error | null): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        if (err) {
          child.kill()
          reject(err)
        } else resolve(out)
      }
      const timer = setTimeout(() => finish(new Error('lc-label timed out')), timeoutMs)
      const onAbort = (): void => finish(new Error('aborted'))
      signal?.addEventListener('abort', onAbort)
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (d: string) => (out += d))
      child.on('error', (e) => finish(e))
      child.on('close', (code) =>
        finish(code === 0 ? null : new Error(`lc-label exited with ${code}`))
      )
      // A helper that left early closes the pipe: its exit code tells the story.
      child.stdin.on('error', () => undefined)
      child.stdin.end(input)
    })
}

/** About a second a question was measured (2026-12-15); the first one also loads the model. */
const timeoutFor = (items: number): number => 15_000 + 4_000 * items
const CHECK_TIMEOUT_MS = 10_000

export class AppleLabeller implements Labeller {
  readonly name = 'apple' as const

  constructor(
    private readonly deps: {
      run: HelperRun
      /** Used when Apple's model is off or fails. */
      fallback: Labeller
      onError?: (e: unknown) => void
    }
  ) {}

  /** Free when Apple's model is on; asked each time, as he can turn Apple Intelligence on or off. */
  async free(): Promise<boolean> {
    try {
      const reply = JSON.parse(await this.deps.run(['check'], '', CHECK_TIMEOUT_MS)) as {
        available?: unknown
      }
      return reply.available === true
    } catch (e) {
      this.deps.onError?.(e)
      return false
    }
  }

  async label(
    items: LabelItem[],
    topics: TopicRef[],
    signal?: AbortSignal,
    paidAllowed = true
  ): Promise<Labelled> {
    try {
      const labels = await this.onDevice(items, topics, signal)
      if (labels.size > 0 || items.length === 0) return { by: 'apple', labels }
      throw new Error('lc-label gave no topics')
    } catch (e) {
      signal?.throwIfAborted()
      this.deps.onError?.(e)
      if (!paidAllowed) throw new PaidNotAllowed()
      return this.deps.fallback.label(items, topics, signal, paidAllowed)
    }
  }

  private async onDevice(
    items: LabelItem[],
    topics: TopicRef[],
    signal?: AbortSignal
  ): Promise<Map<string, string>> {
    const input = JSON.stringify({
      topics: topics.map(({ code, name }) => ({ code, name })),
      items: items.map(({ id, snippet }) => ({ id, snippet: snippet.slice(0, SNIPPET_MAX) }))
    })
    const reply = JSON.parse(
      await this.deps.run(['label'], input, timeoutFor(items.length), signal)
    ) as { labels?: Record<string, unknown> }
    const ids = new Set(items.map((i) => i.id))
    const codes = new Set(topics.map((t) => t.code))
    const out = new Map<string, string>()
    for (const [id, code] of Object.entries(reply.labels ?? {}))
      if (ids.has(id) && typeof code === 'string' && codes.has(code)) out.set(id, code)
    return out
  }
}
