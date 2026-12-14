import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProbeSummary } from '../../../core/types'
import { MarkdownMath } from './MarkdownMath'

/** What probing found, strand by strand. The teacher's own "build from" note stays hidden. */
export function ProbeSummaryCard({ probe }: { probe: ProbeSummary }): JSX.Element {
  const { t } = useTranslation()
  const misconceptions = probe.strands.flatMap((s) => s.misconceptions)
  return (
    <section className="probe-card">
      <h2 className="probe-title">{t('lesson.probe.title')}</h2>
      <div className="probe-goal">
        <span className="field-label">{t('lesson.probe.your_goal')}</span>
        <MarkdownMath markdown={probe.goal} inline />
      </div>
      <table className="probe-table">
        <thead>
          <tr>
            <th scope="col">{t('lesson.probe.area')}</th>
            <th scope="col">{t('lesson.probe.solid')}</th>
            <th scope="col">{t('lesson.probe.shaky')}</th>
          </tr>
        </thead>
        <tbody>
          {probe.strands.map((s) => (
            <tr key={s.name}>
              <th scope="row">{s.name}</th>
              <td>
                <MarkdownMath markdown={s.floor} inline />
              </td>
              <td>
                <MarkdownMath markdown={s.ceiling} inline />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {misconceptions.length > 0 && (
        <div className="probe-misconceptions">
          <span className="field-label">{t('lesson.probe.untangle')}</span>
          <ul>
            {misconceptions.map((m) => (
              <li key={m}>
                <MarkdownMath markdown={m} inline />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** Shown while the plan waits for him: one click starts teaching, or he writes below to change it. */
export function PlanReady({
  disabled,
  onStart,
  onOpenPlan
}: {
  disabled: boolean
  onStart: () => void
  onOpenPlan: () => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="plan-ready">
      <p>{t('lesson.plan_ready.text')}</p>
      <div className="plan-ready-actions">
        <button className="btn" onClick={onOpenPlan}>
          {t('lesson.plan_ready.open_plan')}
        </button>
        <button className="btn btn-primary" disabled={disabled} onClick={onStart}>
          {t('lesson.plan_ready.start')}
        </button>
      </div>
    </div>
  )
}
