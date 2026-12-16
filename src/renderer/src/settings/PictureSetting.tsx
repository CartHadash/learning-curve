import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow, Switch } from './SettingRow'

/**
 * Settings › Library folders: whether slide pages with maths or a graph go to a small vision
 * model once (picture slides design §5). On by default; the Mac's own text recognition always runs.
 */
export function PictureSetting(): JSX.Element {
  const { t } = useTranslation()
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    void window.lc
      .invoke('pipeline:vision', undefined)
      .then(setOn)
      .catch(() => setOn(true))
  }, [])
  return (
    <div className="setting-rows">
      <SettingRow
        title={t('settings.general.pictures_title')}
        description={t('settings.general.pictures_text')}
      >
        {(labelId) => (
          <Switch
            checked={on ?? true}
            disabled={on === null}
            labelledBy={labelId}
            onChange={(next) => {
              setOn(next)
              window.lc
                .invoke('pipeline:set-vision', { on: next })
                .then(setOn)
                .catch((e: unknown) => {
                  console.warn('The slide pictures setting could not be saved:', e)
                  setOn(!next)
                })
            }}
          />
        )}
      </SettingRow>
    </div>
  )
}
