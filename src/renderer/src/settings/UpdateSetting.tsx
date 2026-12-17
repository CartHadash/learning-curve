import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow, Switch } from './SettingRow'

/** Settings › General: whether the app looks for new versions (docs/plans/2026-12-17-updater.md). */
export function UpdateSetting(): JSX.Element {
  const { t } = useTranslation()
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    void window.lc.invoke('update:checks', undefined).then(setOn)
  }, [])
  return (
    <div className="setting-rows">
      <SettingRow
        title={t('settings.general.updates')}
        description={t('settings.general.updates_note')}
      >
        {(labelId) => (
          <Switch
            checked={on ?? true}
            disabled={on === null}
            labelledBy={labelId}
            onChange={(next) =>
              void window.lc.invoke('update:set-checks', { on: next }).then(setOn)
            }
          />
        )}
      </SettingRow>
    </div>
  )
}
