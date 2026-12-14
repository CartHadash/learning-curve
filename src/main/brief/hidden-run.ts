/**
 * The hidden `--brief` run launchd starts each morning, and how it ends. Kept free of Electron so
 * it can be tested: index.ts supplies the brief, the clock and the exit itself.
 */
import type { BriefChannel, BriefService } from './brief-service'

/** `'keep-notifications'` when the run posted a Mac notification that must outlive it. */
export type HiddenExit = 'quit' | 'keep-notifications'

/** Time for a posted notification to be handed to macOS before the run ends. */
export const NOTIFY_SETTLE_MS = 3000
/** Right after the Mac wakes the network may not be back: Telegram gets a few tries. */
export const TELEGRAM_TRIES = 4
export const TELEGRAM_RETRY_MS = 20_000
/** How long a send waits for Toddle, and for Telegram, before giving up (brief-runtime.ts). */
export const REFRESH_TIMEOUT_MS = 15_000
export const TELEGRAM_TIMEOUT_MS = 20_000
/** The longest one send can take. */
export const SEND_WORST_MS = REFRESH_TIMEOUT_MS + TELEGRAM_TIMEOUT_MS
/** The hidden run's watchdog: whatever happens, it ends this long after starting. */
export const WATCHDOG_MS = 3 * 60_000

type Closable = {
  once(event: 'close', fn: () => void): unknown
  once(event: 'click', fn: () => void): unknown
}

/** Keeps `n` referenced in `live` until it closes or is clicked (macOS may not report a close
 * after a click), so it isn't collected while still shown. */
export function keepUntilClosed<T extends Closable>(n: T, live: Set<T>): T {
  live.add(n)
  n.once('close', () => live.delete(n))
  n.once('click', () => live.delete(n))
  return n
}

/** A run that posted the Mac notification must end without withdrawing it (spec §5). */
export function exitFor(sent: ReadonlySet<BriefChannel>): HiddenExit {
  return sent.has('mac') ? 'keep-notifications' : 'quit'
}

/**
 * Sends the brief if due, with retries for Telegram, recording each channel sent in `sent`.
 * With a `deadline` (the watchdog's time, by `now`), a try starts only if its wait, its worst-case
 * send and the settle wait all fit before it: send() marks a channel sent before it awaits, so a
 * run cut off mid-send would record Telegram as sent today when it wasn't.
 */
export async function runHiddenBrief(deps: {
  brief: Pick<BriefService, 'due' | 'owed' | 'send'>
  wait: (ms: number) => Promise<void>
  sent: Set<BriefChannel>
  log?: (msg: string) => void
  now?: () => number
  deadline?: number
}): Promise<HiddenExit> {
  const { brief, wait, sent, now = Date.now, deadline = Infinity } = deps
  try {
    if (!brief.due()) return 'quit'
    for (let tries = 0; tries < TELEGRAM_TRIES && brief.owed().length; tries++) {
      const pause = tries ? TELEGRAM_RETRY_MS : 0
      if (now() + pause + SEND_WORST_MS + NOTIFY_SETTLE_MS > deadline) {
        deps.log?.('no time left for another try before the watchdog')
        break
      }
      if (pause) await wait(pause)
      for (const c of (await brief.send()).sent) sent.add(c)
    }
  } catch (e) {
    deps.log?.(e instanceof Error ? e.message : String(e))
  }
  if (sent.has('mac')) await wait(NOTIFY_SETTLE_MS)
  return exitFor(sent)
}
