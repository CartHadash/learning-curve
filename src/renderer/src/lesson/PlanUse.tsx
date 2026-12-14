import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { parseUsageState, type PlanUsage, type UsageState } from '../../../core/usage/usage'
import { useLocale } from '../app/language'

/** The two limits of his Claude plan shown, in this order. */
const WINDOWS = ['five_hour', 'seven_day'] as const

/**
 * His Claude plan's use, in Context (fix round 2026-12-13): one line for the 5-hour limit and one
 * for the weekly limit, each with the share used and when it resets. The figures are the last
 * ones Claude reported during a run on his login; nothing is fetched for this.
 */
export function PlanUse(): JSX.Element | null {
  const { t } = useTranslation()
  const locale = useLocale()
  /** The last figures and when they were asked for. */
  const [got, setGot] = useState<{ usage: UsageState | null; at: number } | null>(null)
  useEffect(() => {
    // Without the app bridge (some screens in tests) the figures are simply not known.
    const lc = window.lc as typeof window.lc | undefined
    void Promise.resolve(lc ? lc.invoke('usage:get', undefined) : null)
      .then((u) => setGot({ usage: parseUsageState(u), at: Date.now() }))
      .catch(() => setGot({ usage: null, at: Date.now() }))
  }, [])
  if (!got) return null
  const { usage, at: now } = got

  const when = (ms: number): string =>
    new Date(ms).toLocaleString(
      locale,
      ms - now < 86_400_000
        ? { hour: '2-digit', minute: '2-digit' }
        : { weekday: 'short', hour: '2-digit', minute: '2-digit' }
    )
  const line = (u: PlanUsage | undefined): string => {
    // A window that has reset since its last figure is not known again until the next report.
    if (
      !u ||
      (u.resetsAt && u.resetsAt <= now) ||
      (u.percent === undefined && u.status !== 'rejected')
    )
      return t('lesson.plan_use.unknown')
    const percent = u.status === 'rejected' ? 100 : (u.percent ?? 0)
    return u.resetsAt
      ? t('lesson.plan_use.used_resets', { percent, when: when(u.resetsAt) })
      : t('lesson.plan_use.used', { percent })
  }

  return (
    <section className="context-plan">
      <h2 className="pop-title">{t('lesson.plan_use.title')}</h2>
      <dl>
        {WINDOWS.map((w) => (
          <div key={w}>
            <dt>{t(`lesson.plan_use.${w}`)}</dt>
            <dd>{line(usage?.windows[w])}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
