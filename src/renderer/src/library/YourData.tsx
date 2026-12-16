import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Res } from '../../../shared/ipc'
import { START_FRESH_PHRASES, confirmsStartFresh } from '../../../core/app/data-items'
import { clean } from '../subjects/errors'
import { SettingRow } from '../settings/SettingRow'
import { UsageReport } from './UsageReport'
import { TutorMistakes } from './TutorMistakes'
import { HistoryImport } from './HistoryImport'

/**
 * Where the app keeps his data, the usage report and the tutor's mistakes (each opened as its own
 * page here), and starting
 * fresh (everything moved to the Bin).
 */
export function YourData(): JSX.Element | null {
  const { t, i18n } = useTranslation()
  const [info, setInfo] = useState<Res<'app:data-info'> | null>(null)
  /** The size couldn't be read: say so, and keep Start fresh within reach. */
  const [unread, setUnread] = useState(false)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState(false)
  const [mistakes, setMistakes] = useState(false)

  useEffect(() => {
    void window.lc.invoke('app:data-info', undefined).then(
      (d) => {
        if (d && typeof d.dir === 'string') setInfo(d)
        else setUnread(true)
      },
      () => setUnread(true)
    )
  }, [])
  if (report) return <UsageReport onBack={() => setReport(false)} />
  if (mistakes) return <TutorMistakes onBack={() => setMistakes(false)} />
  if (!info && !unread) return null

  return (
    <section className="your-data" aria-label={t('library.data.title')}>
      <div className="setting-rows">
        <SettingRow
          title={t('settings.data.where')}
          description={
            info
              ? t('library.data.kept_in', {
                  dir: info.dir.replace(/^\/Users\/[^/]+/, '~'),
                  mb: Math.round(info.bytes / 1_000_000)
                })
              : t('library.data.unread')
          }
        />
        <SettingRow title={t('settings.data.usage')} description={t('settings.data.usage_text')}>
          {() => (
            <button className="btn btn-quiet btn-small" onClick={() => setReport(true)}>
              {t('settings.data.usage_show')}
            </button>
          )}
        </SettingRow>
        <SettingRow
          title={t('settings.mistakes.row')}
          description={t('settings.mistakes.row_text')}
        >
          {() => (
            <button className="btn btn-quiet btn-small" onClick={() => setMistakes(true)}>
              {t('settings.mistakes.show')}
            </button>
          )}
        </SettingRow>
        <HistoryImport />
        <SettingRow
          title={t('settings.data.start_fresh')}
          description={t('settings.data.start_fresh_text')}
        >
          {() =>
            !open && (
              <button className="btn btn-quiet btn-small" onClick={() => setOpen(true)}>
                {t('library.data.start_fresh')}
              </button>
            )
          }
        </SettingRow>
      </div>
      {open && (
        <div className="start-fresh">
          <p>{t('library.data.warning')}</p>
          <label>
            <span>
              {t('library.data.type_to_confirm', {
                phrase: i18n.language === 'ru' ? START_FRESH_PHRASES.ru : START_FRESH_PHRASES.en
              })}
            </span>
            <input value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </label>
          <div className="idea-actions">
            <button
              className="btn btn-danger"
              disabled={busy || !confirmsStartFresh(typed)}
              onClick={() => {
                setBusy(true)
                setError(null)
                void window.lc
                  .invoke('app:start-fresh', { confirm: typed })
                  .catch((e: unknown) => setError(clean(e)))
                  .finally(() => setBusy(false))
              }}
            >
              {t('library.data.erase')}
            </button>
            <button
              className="btn btn-quiet"
              onClick={() => {
                setOpen(false)
                setTyped('')
              }}
            >
              {t('library.data.keep')}
            </button>
          </div>
          {error && <p className="error-text">{error}</p>}
        </div>
      )}
    </section>
  )
}
