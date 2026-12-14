import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { UsageReport as Report } from '../../../core/usage/report'
import { FEATURE_NAMES } from '../../../core/usage/report'
import { clean } from '../subjects/errors'

/**
 * Settings › Your data › Usage report (first-run setup design §7): exactly what Save report…
 * writes, shown as it is. The values are the file's own (job kinds, `done`, `ib`), so what he
 * reads is what he sends.
 */
export function UsageReport(props: { onBack: () => void }): JSX.Element {
  const { t, i18n } = useTranslation()
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    void window.lc.invoke('usage:report', undefined).then(
      (r) => live && setReport(r),
      (e: unknown) => live && setError(clean(e))
    )
    return () => {
      live = false
    }
  }, [])

  const number = new Intl.NumberFormat(i18n.language)
  const n = (v: number): string => number.format(v)
  const value = (v: string | number | null): string =>
    v === null ? t('settings.usage.none') : typeof v === 'number' ? n(v) : v
  const tokenHeads = ['col_input', 'col_cache_read', 'col_cache_write', 'col_output'] as const
  const tokenCells = (r: {
    input: number
    cacheRead: number
    cacheWrite: number
    output: number
  }): JSX.Element => (
    <>
      <td>{n(r.input)}</td>
      <td>{n(r.cacheRead)}</td>
      <td>{n(r.cacheWrite)}</td>
      <td>{n(r.output)}</td>
    </>
  )

  return (
    <section className="usage-report" aria-labelledby="usage-report-title">
      <div>
        <button className="btn btn-quiet btn-small" onClick={props.onBack}>
          {t('settings.usage.back')}
        </button>
      </div>
      <h2 id="usage-report-title">{t('settings.usage.title')}</h2>
      <p className="setting-intro">{t('settings.usage.intro')}</p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {report && (
        <>
          <div className="setting-rows usage-sheet">
            <table className="library-table" aria-label={t('settings.usage.facts')}>
              <tbody>
                {(
                  [
                    ['app', report.app],
                    ['macos', report.macos],
                    ['language', report.language],
                    ['programme', report.programmeKind],
                    ['subjects', report.subjects],
                    ['setup_minutes', report.setup.minutes],
                    ['setup_ended', report.setup.ended]
                  ] as const
                ).map(([key, v]) => (
                  <tr key={key}>
                    <th scope="row">{t(`settings.usage.${key}`)}</th>
                    <td>{value(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Part title={t('settings.usage.by_job')} empty={!report.byJob.length}>
            <thead>
              <tr>
                <th scope="col">{t('settings.usage.col_job')}</th>
                <th scope="col">{t('settings.usage.col_runs')}</th>
                {tokenHeads.map((h) => (
                  <th scope="col" key={h}>
                    {t(`settings.usage.${h}`)}
                  </th>
                ))}
                <th scope="col">{t('settings.usage.col_ms')}</th>
              </tr>
            </thead>
            <tbody>
              {report.byJob.map((r) => (
                <tr key={r.job}>
                  <th scope="row">{r.job}</th>
                  <td>{n(r.runs)}</td>
                  {tokenCells(r)}
                  <td>{n(r.ms)}</td>
                </tr>
              ))}
            </tbody>
          </Part>

          <Part title={t('settings.usage.by_lesson')} empty={!report.byLesson.length}>
            <thead>
              <tr>
                <th scope="col">{t('settings.usage.col_lesson')}</th>
                <th scope="col">{t('settings.usage.col_runs')}</th>
                {tokenHeads.map((h) => (
                  <th scope="col" key={h}>
                    {t(`settings.usage.${h}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.byLesson.map((r) => (
                <tr key={r.lesson}>
                  <th scope="row">{r.lesson}</th>
                  <td>{n(r.runs)}</td>
                  {tokenCells(r)}
                </tr>
              ))}
            </tbody>
          </Part>

          <Part title={t('settings.usage.by_week')} empty={!report.byWeek.length}>
            <thead>
              <tr>
                <th scope="col">{t('settings.usage.col_week')}</th>
                {tokenHeads.map((h) => (
                  <th scope="col" key={h}>
                    {t(`settings.usage.${h}`)}
                  </th>
                ))}
                <th scope="col">{t('settings.usage.col_week_max')}</th>
              </tr>
            </thead>
            <tbody>
              {report.byWeek.map((r) => (
                <tr key={r.week}>
                  <th scope="row">{r.week}</th>
                  {tokenCells(r)}
                  <td>
                    {r.weekPercentMax === null
                      ? t('settings.usage.none')
                      : t('settings.usage.percent', { n: r.weekPercentMax })}
                  </td>
                </tr>
              ))}
            </tbody>
          </Part>

          <Part title={t('settings.usage.features')} empty={false}>
            <thead>
              <tr>
                <th scope="col">{t('settings.usage.col_feature')}</th>
                <th scope="col">{t('settings.usage.col_count')}</th>
              </tr>
            </thead>
            <tbody>
              {FEATURE_NAMES.map((f) => (
                <tr key={f}>
                  <th scope="row">{t(`settings.usage.feature.${f}`)}</th>
                  <td>{n(report.features[f])}</td>
                </tr>
              ))}
            </tbody>
          </Part>

          <div className="idea-actions">
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                setError(null)
                setSaved(null)
                void window.lc
                  .invoke('usage:save', undefined)
                  .then((path) => path && setSaved(path.replace(/^\/Users\/[^/]+/, '~')))
                  .catch((e: unknown) => setError(clean(e)))
                  .finally(() => setBusy(false))
              }}
            >
              {t('settings.usage.save')}
            </button>
          </div>
          {saved && (
            <p className="setting-note" role="status">
              {t('settings.usage.saved', { path: saved })}
            </p>
          )}
        </>
      )}
    </section>
  )
}

/** One of the report's tables, under its own heading; a sentence when it has no rows yet. */
function Part(props: { title: string; empty: boolean; children: ReactNode }): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="usage-part">
      <h3>{props.title}</h3>
      {props.empty ? (
        <p className="setting-note muted">{t('settings.usage.empty')}</p>
      ) : (
        <div className="setting-rows usage-sheet">
          <table className="library-table" aria-label={props.title}>
            {props.children}
          </table>
        </div>
      )}
    </div>
  )
}
