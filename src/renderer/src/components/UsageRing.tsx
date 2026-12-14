import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  parseUsageState,
  weeklyLabel,
  weeklyUsage,
  type UsageState
} from '../../../core/usage/usage'
import { useLocale } from '../app/language'

/**
 * How much of his weekly Claude limit is used, as a small ring by the model picker (small fixes
 * 2026-12-03); the figure and reset day show on hover. Refreshed when a turn ends and every minute.
 * Hidden until Claude has reported a weekly figure: it only reports the limit nearest to binding.
 * Hidden too while another AI teaches (main then answers null).
 */
export function UsageRing(): JSX.Element | null {
  const { t } = useTranslation()
  const locale = useLocale()
  const [usage, setUsage] = useState<UsageState | null>(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    // Decoration only: without the app bridge (some screens in tests) it simply stays hidden.
    const lc = window.lc as typeof window.lc | undefined
    if (!lc) return
    const load = (): void => {
      void Promise.resolve(lc.invoke('usage:get', undefined))
        .then((u) => setUsage(parseUsageState(u)))
        .catch(() => undefined)
      setNow(new Date())
    }
    load()
    // A change of AI too: the figure is only for Claude on his login, so it hides for another.
    const off = lc.on('turn:update', (u) => {
      if (u.kind === 'state' || u.kind === 'ai') load()
    })
    const timer = setInterval(load, 60_000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])
  const week = weeklyUsage(usage, now)
  const percent = !week ? 0 : week.status === 'rejected' ? 100 : (week.percent ?? 0)
  // The fill starts empty and moves to the figure a frame later, so CSS can let it settle like a
  // needle (motion design 2026-12-03); later changes settle the same way.
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(percent))
    return () => cancelAnimationFrame(id)
  }, [percent])
  if (!week) return null
  const level = percent >= 90 ? 'high' : percent >= 70 ? 'warning' : 'normal'
  const label = weeklyLabel(week, now, t, locale)
  const r = 5.5
  const c = 2 * Math.PI * r
  return (
    <span className="usage-ring" role="img" aria-label={label} title={label} data-level={level}>
      <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true">
        <circle cx="7.5" cy="7.5" r={r} className="usage-ring-track" />
        <circle
          cx="7.5"
          cy="7.5"
          r={r}
          className="usage-ring-fill"
          style={{ strokeDasharray: `${(c * shown) / 100} ${c}` }}
          transform="rotate(-90 7.5 7.5)"
        />
      </svg>
    </span>
  )
}
