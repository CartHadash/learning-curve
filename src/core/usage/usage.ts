/**
 * His Claude plan's usage and how full a lesson's context is (study tools design §3). The Agent
 * SDK reports the plan in rate_limit_event messages; the numbers it gives vary (a fraction or a
 * percentage, seconds or milliseconds), so they are read carefully here and shown in plain words.
 */
import { tEn, type TFunction } from '../../shared/i18n'
import type { ProviderId } from '../ai/providers'
import { DEFAULT_LOCALE } from '../common/dates'

export interface PlanUsage {
  status: 'allowed' | 'allowed_warning' | 'rejected'
  /** Which limit the numbers are about: five_hour, seven_day, … */
  window?: string
  /** 0–100. */
  percent?: number
  /** When it resets, in milliseconds since 1970. */
  resetsAt?: number
}

const STATUSES = ['allowed', 'allowed_warning', 'rejected'] as const

/** The SDK's rate_limit_info, read defensively. Null when it isn't one. */
export function toPlanUsage(info: unknown): PlanUsage | null {
  if (typeof info !== 'object' || info === null) return null
  const i = info as Record<string, unknown>
  const status = STATUSES.find((s) => s === i.status)
  if (!status) return null
  const u: PlanUsage = { status }
  if (typeof i.rateLimitType === 'string') u.window = i.rateLimitType
  if (typeof i.utilization === 'number' && Number.isFinite(i.utilization))
    u.percent = Math.round(
      Math.min(100, Math.max(0, i.utilization <= 1 ? i.utilization * 100 : i.utilization))
    )
  if (typeof i.resetsAt === 'number' && i.resetsAt > 0)
    u.resetsAt = i.resetsAt < 1e12 ? i.resetsAt * 1000 : i.resetsAt
  return u
}

/** A stored PlanUsage read back (from settings), or null when it isn't one. */
export function parsePlanUsage(v: unknown): PlanUsage | null {
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  const status = STATUSES.find((s) => s === o.status)
  if (!status) return null
  const u: PlanUsage = { status }
  if (typeof o.window === 'string') u.window = o.window
  if (typeof o.percent === 'number') u.percent = o.percent
  if (typeof o.resetsAt === 'number') u.resetsAt = o.resetsAt
  return u
}

/**
 * The SDK sometimes reports only a status. Keep the last numbers for the same limit then, so the
 * sidebar doesn't flip between "42%" and "fine".
 */
export function mergePlanUsage(prev: PlanUsage | null, next: PlanUsage): PlanUsage {
  if (!prev || next.percent !== undefined || (next.window && next.window !== prev.window))
    return next
  return { ...prev, status: next.status }
}

const clock = (ms: number): string => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** How full Claude's memory of a lesson is, 0–100, or null without numbers. */
export function contextPercent(
  tokens: number | null | undefined,
  window: number | null | undefined
): number | null {
  if (!tokens || !window) return null
  return Math.min(100, Math.round((tokens / window) * 100))
}

/**
 * The last numbers for each limit (small fixes 2026-12-03). The SDK reports only the limit that is
 * closest to binding, so the weekly figure is kept while 5-hour reports come in. `last` is the
 * limit reported most recently: a report with only a status belongs to it.
 */
export interface UsageState {
  windows: Record<string, PlanUsage>
  last?: string
}

export function recordUsage(prev: UsageState | null, u: PlanUsage): UsageState {
  const windows = { ...(prev?.windows ?? {}) }
  const key = u.window ?? prev?.last
  if (!key) return { windows, last: prev?.last }
  windows[key] = mergePlanUsage(windows[key] ?? null, { ...u, window: key })
  return { windows, last: key }
}

/** A stored UsageState read back; older versions stored one PlanUsage. Null if neither. */
export function parseUsageState(v: unknown): UsageState | null {
  const single = parsePlanUsage(v)
  if (single)
    return single.window ? { windows: { [single.window]: single }, last: single.window } : null
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  if (typeof o.windows !== 'object' || o.windows === null) return null
  const windows: Record<string, PlanUsage> = {}
  for (const [k, w] of Object.entries(o.windows)) {
    const u = parsePlanUsage(w)
    if (u) windows[k] = u
  }
  return typeof o.last === 'string' ? { windows, last: o.last } : { windows }
}

/** The weekly limit's last figure, or null before one is reported or once that week has reset. */
export function weeklyUsage(s: UsageState | null, now: Date): PlanUsage | null {
  const w = s?.windows.seven_day
  if (!w || w.percent === undefined) return null
  if (w.resetsAt && w.resetsAt <= now.getTime()) return null
  return w
}

/**
 * The weekly figure to log beside a run: only a run on his Claude login spends his plan, so a run
 * on an API key (Anthropic's or another service's) logs none.
 */
export function weekPercentFor(active: ProviderId, s: UsageState | null, now: Date): number | null {
  return active === 'claude-sub' ? (weeklyUsage(s, now)?.percent ?? null) : null
}

/** The ring's hover text: "Weekly limit 42%, resets Mon". */
export function weeklyLabel(
  u: PlanUsage,
  now: Date,
  t: TFunction = tEn,
  locale: string = DEFAULT_LOCALE
): string {
  const when =
    u.resetsAt && u.resetsAt > now.getTime()
      ? u.resetsAt - now.getTime() < 86_400_000
        ? clock(u.resetsAt)
        : new Date(u.resetsAt).toLocaleDateString(locale, { weekday: 'short' })
      : null
  const percent = u.percent ?? 0
  if (u.status === 'rejected')
    return when ? t('app.usage.reached_resets', { when }) : t('app.usage.reached')
  return when ? t('app.usage.limit_resets', { percent, when }) : t('app.usage.limit', { percent })
}
