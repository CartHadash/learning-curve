import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from '../settings/SettingRow'
import { useRunSetupAgain } from './rerun'

/** Settings › General › Run setup again. */
export function RunSetupAgain(): JSX.Element {
  const { t } = useTranslation()
  const { run, busy, error } = useRunSetupAgain()
  return (
    <>
      <SettingRow title={t('settings.setup_again')} description={t('settings.setup_again_text')}>
        {() => (
          <button className="btn btn-quiet btn-small" disabled={busy} onClick={run}>
            {t('settings.setup_again_start')}
          </button>
        )}
      </SettingRow>
      {error && <p className="error small">{error}</p>}
    </>
  )
}

/**
 * The quiet line on the start screen after he skipped setup with no subjects: it opens Run setup
 * again, and goes once he has a subject.
 */
export function SetupLine(): JSX.Element | null {
  const { t } = useTranslation()
  const { run, busy, error } = useRunSetupAgain()
  const [show, setShow] = useState(false)
  useEffect(() => {
    let alive = true
    const load = (): void =>
      void window.lc.invoke('profile:get', undefined).then(
        (p) => alive && setShow(p?.origin === 'skipped' && !p.subjects?.length),
        () => undefined
      )
    load()
    // Setup finishing (or a subject added) changes his subjects: home hears it as 'today'.
    const off = window.lc.on('turn:update', (u) => {
      if (u.kind === 'today') load()
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  if (!show) return null
  return (
    <p className="start-setup-line">
      <button className="link-button" disabled={busy} onClick={run}>
        {t('home.setup_line')}
      </button>
      {error && <span className="error small"> {error}</span>}
    </p>
  )
}
