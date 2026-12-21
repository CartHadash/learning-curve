import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { UPDATE_EVENT, type UpdateState } from '../../../shared/ipc'

/**
 * The in-app update notice (docs/plans/2026-12-17-updater.md): a newer version on offer, its
 * download and install, and how it went. It sits with the other banners outside lessons, so an
 * update never interrupts one.
 */
export function UpdateBanner(): JSX.Element | null {
  const { t } = useTranslation()
  const [state, setState] = useState<UpdateState>({ step: 'none' })

  useEffect(() => {
    let live = true
    // A state the main process couldn't give (or an older bridge) leaves the notice hidden.
    window.lc
      .invoke('update:state', undefined)
      .then((s) => {
        if (live && s) setState(s)
      })
      .catch(() => undefined)
    const off = window.lc.on(UPDATE_EVENT, (s) => s && setState(s))
    return () => {
      live = false
      off?.()
    }
  }, [])

  if (state.step === 'none') return null
  const install = (): void => void window.lc.invoke('update:install', undefined)
  const dismiss = (): void => void window.lc.invoke('update:dismiss', undefined)
  const quiet = (label: string, onClick: () => void): JSX.Element => (
    <button className="btn btn-quiet" onClick={onClick}>
      {label}
    </button>
  )

  let text: string
  let actions: JSX.Element | null = null
  switch (state.step) {
    case 'available':
      text = t('app.update.available', { version: state.version })
      actions = (
        <span className="banner-actions">
          <a className="btn btn-quiet" href={state.page} target="_blank" rel="noreferrer">
            {t('app.update.whats_new')}
          </a>
          {quiet(t('app.update.later'), dismiss)}
          <button className="btn btn-primary" onClick={install}>
            {t('app.update.install')}
          </button>
        </span>
      )
      break
    case 'downloading':
      text = t('app.update.downloading', { version: state.version, percent: state.percent })
      break
    case 'installing':
      text = t('app.update.installing', { version: state.version })
      break
    case 'installed':
      text = t('app.update.installed', { version: state.version })
      actions = quiet(t('app.shell.dismiss'), dismiss)
      break
    case 'failed':
      text = t(`app.update.failed_${state.reason}`, { version: state.version })
      actions = (
        <span className="banner-actions">
          {(state.reason === 'network' || state.reason === 'disk') &&
            quiet(t('app.update.retry'), install)}
          {quiet(t('app.shell.dismiss'), dismiss)}
        </span>
      )
      break
  }

  return (
    <div className="banner banner-row update-banner" role="status">
      <span>{text}</span>
      {actions}
    </div>
  )
}
