import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Res } from '../../../shared/ipc'
import { clean } from '../subjects/errors'
import { SettingRow } from '../settings/SettingRow'

/** Rows that didn't match, shown at most; the rest are counted. */
const MAX_SHOWN = 100

/**
 * Settings › Data: his question history imported once from a CSV, so generated papers pick
 * questions he hasn't used yet. Rows that fit no question are listed by row number. Sits inside
 * the section's sheet of rows, so the result is part of that sheet.
 */
export function HistoryImport(): JSX.Element {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<NonNullable<Res<'pipeline:import-history'>> | null>(null)

  const run = (): void => {
    setBusy(true)
    setError(null)
    void window.lc
      .invoke('pipeline:import-history', undefined)
      .then((r) => {
        if (r) setResult(r)
      })
      .catch((e: unknown) => setError(clean(e)))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <SettingRow title={t('settings.data.history')} description={t('settings.data.history_text')}>
        {() => (
          <button className="btn btn-quiet btn-small" disabled={busy} onClick={run}>
            {t('settings.data.history_import')}
          </button>
        )}
      </SettingRow>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div role="status">
          <p className="setting-note">
            {t('settings.data.history_matched', { count: result.matched })}{' '}
            {result.uses
              ? t('settings.data.history_uses', { count: result.uses })
              : t('settings.data.history_no_new')}
          </p>
          {result.unmatched.length > 0 && (
            <div className="usage-sheet">
              <table className="library-table" aria-label={t('settings.data.history_unmatched')}>
                <thead>
                  <tr>
                    <th scope="col">{t('settings.data.history_col_row')}</th>
                    <th scope="col">{t('settings.data.history_col_why')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.unmatched.slice(0, MAX_SHOWN).map((m) => (
                    <tr key={m.row}>
                      <td>{m.row}</td>
                      <td>
                        {m.reason === 'no-file'
                          ? t('settings.data.history_no_file')
                          : t('settings.data.history_no_question')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.unmatched.length > MAX_SHOWN && (
                <p className="setting-note muted">
                  {t('settings.data.history_more', {
                    count: result.unmatched.length - MAX_SHOWN
                  })}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </>
  )
}
