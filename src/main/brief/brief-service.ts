/**
 * Sends the daily brief (spec §5.7) once a day: a Mac notification and/or a Telegram message,
 * built from the Today view. The app (when open) and the hidden launchd run both ask; the first
 * to claim today sends, the other skips.
 */
import { composeBrief } from '../../core/brief/compose'
import type { LearningView } from '../../core/brief/learning'
import type { TodayView } from '../../core/today/view'
import { mainLocale, tMain } from '../language/i18n'

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }
export type BriefChannel = 'mac' | 'telegram'

export interface BriefSettings {
  on: boolean
  /** HH:MM, local time. */
  time: string
  mac: boolean
  telegram: boolean
  lastSent: string | null
  /** When a brief last went out (ISO time), for "Sent today at…". */
  lastSentAt: string | null
}

const DEFAULT_TIME = '07:30'
/** After a channel fails, wait this long before the open app tries again. */
const RETRY_MS = 10 * 60_000
const pad = (n: number): string => String(n).padStart(2, '0')
const localDay = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export class BriefService {
  constructor(
    private readonly deps: {
      settings: Settings
      today: () => TodayView
      learning: () => LearningView
      /** Refreshes Toddle first (the caller caps how long it may take). */
      refresh: () => Promise<void>
      notify: (title: string, body: string) => void
      /** Sends to his linked chat, or null when no bot is linked (asked each time). */
      telegram: () => ((text: string) => Promise<void>) | null
      now?: () => Date
    }
  ) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  settings(): BriefSettings {
    const s = this.deps.settings
    return {
      on: s.get('brief_on') === '1',
      time: s.get('brief_time') ?? DEFAULT_TIME,
      mac: s.get('brief_mac') !== '0',
      telegram: s.get('brief_telegram') !== '0',
      lastSent: s.get('brief_last_mac') ?? s.get('brief_last_telegram'),
      lastSentAt: s.get('brief_last_at')
    }
  }

  set(p: { on?: boolean; time?: string; mac?: boolean; telegram?: boolean }): BriefSettings {
    const s = this.deps.settings
    if (p.time !== undefined) {
      const m = /^(\d{2}):(\d{2})$/.exec(p.time)
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59)
        throw new Error(tMain('main.brief.service.time_format'))
      s.set('brief_time', p.time)
    }
    if (p.on !== undefined) s.set('brief_on', p.on ? '1' : '0')
    if (p.mac !== undefined) s.set('brief_mac', p.mac ? '1' : '0')
    if (p.telegram !== undefined) s.set('brief_telegram', p.telegram ? '1' : '0')
    return this.settings()
  }

  private lastKey(c: BriefChannel): string {
    return c === 'mac' ? 'brief_last_mac' : 'brief_last_telegram'
  }

  /** The channels switched on and usable now (Telegram only while a bot is linked). */
  private channels(): BriefChannel[] {
    const st = this.settings()
    const out: BriefChannel[] = []
    if (st.mac) out.push('mac')
    if (st.telegram && this.deps.telegram()) out.push('telegram')
    return out
  }

  /** Channels that haven't had today's brief yet. */
  owed(): BriefChannel[] {
    const today = localDay(this.now())
    return this.channels().filter((c) => this.deps.settings.get(this.lastKey(c)) !== today)
  }

  /** On, past today's time, a channel still owed today, and not waiting after a failure. */
  due(): boolean {
    const st = this.settings()
    if (!st.on) return false
    const now = this.now()
    const [h, m] = st.time.split(':').map(Number)
    const past = now.getHours() > h || (now.getHours() === h && now.getMinutes() >= m)
    const retryAt = Number(this.deps.settings.get('brief_retry_at') ?? 0)
    return past && now.getTime() >= retryAt && this.owed().length > 0
  }

  /** Sends today's brief to each channel still owed it (every channel with force). Each channel
   * is claimed before any await, so the app and the hidden run never both send it; a channel that
   * fails is released, to be tried again after a short wait. */
  async send(
    opts: { force?: boolean } = {}
  ): Promise<{ sent: BriefChannel[]; skipped: string | null }> {
    const s = this.deps.settings
    const now = this.now()
    const today = localDay(now)
    const targets = opts.force ? this.channels() : this.owed()
    if (!targets.length)
      return {
        sent: [],
        skipped: opts.force
          ? tMain('main.brief.service.no_channel')
          : tMain('main.brief.service.already_sent')
      }
    const before = new Map(targets.map((c) => [c, s.get(this.lastKey(c))]))
    for (const c of targets) s.set(this.lastKey(c), today) // claim, before any await
    const sent: BriefChannel[] = []
    let failed = false
    try {
      await this.deps.refresh().catch(() => undefined)
      const brief = composeBrief(this.deps.today(), this.deps.learning(), tMain, mainLocale())
      for (const c of targets) {
        try {
          if (c === 'mac') this.deps.notify(brief.title, brief.body)
          else {
            const tg = this.deps.telegram()
            if (!tg) throw new Error(tMain('main.brief.service.no_bot'))
            await tg(brief.text.slice(0, 4000))
          }
          sent.push(c)
        } catch {
          failed = true
        }
      }
    } catch (e) {
      failed = true
      throw e
    } finally {
      for (const c of targets) if (!sent.includes(c)) s.set(this.lastKey(c), before.get(c) ?? null)
      if (sent.length) s.set('brief_last_at', now.toISOString())
      if (failed) s.set('brief_retry_at', String(now.getTime() + RETRY_MS))
      else s.set('brief_retry_at', null)
    }
    return { sent, skipped: sent.length ? null : tMain('main.brief.service.nothing_sent') }
  }
}
