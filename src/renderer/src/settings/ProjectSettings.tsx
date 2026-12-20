import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow, Switch } from './SettingRow'

/**
 * Settings › General: whether a lesson that teaches a programming language offers to become a
 * project (v0.3.0). The same choice as "Don't ask again" on the offer itself, and back.
 */
export function ProjectSettings(): JSX.Element | null {
  const { t } = useTranslation()
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    void Promise.resolve(window.lc.invoke('projects:suggest-code', undefined))
      .then((v) => {
        if (live) setOn(v !== false)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  if (on === null) return null
  return (
    <div className="setting-rows">
      <SettingRow
        title={t('settings.general.project_suggest_title')}
        description={t('settings.general.project_suggest_text')}
      >
        {(labelId) => (
          <Switch
            checked={on}
            labelledBy={labelId}
            onChange={(next) => {
              setOn(next)
              window.lc
                .invoke('projects:set-suggest-code', { on: next })
                .then(setOn)
                .catch((e: unknown) => {
                  setOn(!next)
                  console.warn('The project suggestion setting could not be saved:', e)
                })
            }}
          />
        )}
      </SettingRow>
    </div>
  )
}
