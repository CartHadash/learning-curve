import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TodayView } from '../../../shared/ipc'
import { clean } from '../subjects/errors'
import { SettingRow } from '../settings/SettingRow'

/**
 * Toddle and the exam date, in Settings › Deadlines (final-version design §5.6): connect the
 * calendar link (stored encrypted, never shown again), refresh or disconnect it, and set when
 * exams start.
 */
export function ToddleSettings(): JSX.Element | null {
  const { t } = useTranslation()
  const [v, setV] = useState<TodayView | null>(null)
  const [link, setLink] = useState('')
  const [examDate, setExamDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const show = useCallback((next: TodayView | null | undefined): void => {
    if (!next) return
    setV(next)
    setExamDate(next.examDate ?? '')
  }, [])
  useEffect(() => {
    void window.lc.invoke('today:get', undefined).then(show, () => undefined)
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'today')
        void window.lc.invoke('today:get', undefined).then(show, () => undefined)
    })
  }, [show])

  const run = (p: Promise<TodayView>, after?: () => void): void => {
    setBusy(true)
    setError(null)
    void p
      .then(
        (next) => {
          show(next)
          after?.()
        },
        (e: unknown) => setError(clean(e))
      )
      .finally(() => setBusy(false))
  }

  if (!v) return null
  return (
    <>
      <div className="setting-rows">
        <SettingRow
          title={t('settings.toddle_title')}
          description={
            v.toddle.connected ? t('library.toddle.connected') : t('library.toddle.intro')
          }
        >
          {() =>
            v.toddle.connected ? (
              <>
                <button
                  className="btn btn-quiet btn-small"
                  disabled={busy}
                  onClick={() => run(window.lc.invoke('toddle:refresh', undefined))}
                >
                  {t('library.toddle.refresh')}
                </button>
                <button
                  className="btn btn-quiet btn-small"
                  disabled={busy}
                  onClick={() => run(window.lc.invoke('toddle:disconnect', undefined))}
                >
                  {t('library.toddle.disconnect')}
                </button>
              </>
            ) : (
              <>
                <input
                  type="password"
                  aria-label={t('library.toddle.link_label')}
                  placeholder={t('library.toddle.link_placeholder')}
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                />
                <button
                  className="btn btn-small"
                  disabled={busy || !link.trim()}
                  onClick={() =>
                    run(window.lc.invoke('toddle:connect', { url: link.trim() }), () => setLink(''))
                  }
                >
                  {t('library.toddle.connect')}
                </button>
              </>
            )
          }
        </SettingRow>
        <SettingRow title={t('library.toddle.exams_start')} description={t('settings.exams_text')}>
          {(id) => (
            <>
              <input
                type="date"
                aria-labelledby={id}
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
              />
              <button
                className="btn btn-small"
                aria-label={t('library.toddle.save_exam_date')}
                disabled={busy || !examDate || examDate === v.examDate}
                onClick={() => run(window.lc.invoke('today:set', { examDate }))}
              >
                {t('common.save')}
              </button>
            </>
          )}
        </SettingRow>
      </div>
      {v.toddle.error && (
        <p className="setting-note error-text">
          {t('library.toddle.error', { error: v.toddle.error })}
        </p>
      )}
      {error && (
        <p className="setting-note error-text" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
