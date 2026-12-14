import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * The band along the top of the window that lets it be dragged (macOS draws its window buttons
 * over it). In the Trial build (first-run setup design §8) it carries a small, quiet "Trial" mark,
 * on every page, setup's included, so the Trial is never taken for his own app. His app shows
 * nothing there.
 */
export function TitleBar(): JSX.Element {
  const { t } = useTranslation()
  const [trial, setTrial] = useState(false)
  useEffect(() => {
    let live = true
    try {
      void Promise.resolve(window.lc.invoke('app:identity', undefined)).then(
        (r) => live && setTrial(r?.trial === true),
        () => undefined
      )
    } catch {
      // No answer means his own app: no mark.
    }
    return () => {
      live = false
    }
  }, [])
  if (!trial) return <div className="titlebar" aria-hidden="true" />
  return (
    <div className="titlebar">
      <span className="titlebar-trial label-caps">{t('app.shell.trial')}</span>
    </div>
  )
}
