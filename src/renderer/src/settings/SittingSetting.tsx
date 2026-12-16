import { useContext, useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow, Switch } from './SettingRow'
import { SittingSlider } from '../study/SittingSlider'
import { loadSitting, setSitting, useClock } from '../study/clock'
import { FirstRunContext } from '../first-run/FirstRunContext'

/**
 * Settings › General: study time as a whole, then how long he usually sits (run 3). The lesson's
 * sand clock times this. With study time off the usual time hides with everything else about time.
 */
export function SittingSetting(): JSX.Element {
  const { t } = useTranslation()
  const { sitting } = useClock()
  const first = useContext(FirstRunContext)
  useEffect(loadSitting, [])
  return (
    <div className="setting-rows">
      <SettingRow
        title={t('settings.general.time_title')}
        description={t('settings.general.time_text')}
      >
        {(labelId) => (
          <Switch
            checked={first.time}
            labelledBy={labelId}
            onChange={(on) => {
              first
                .setTab('time', on)
                .catch((e: unknown) =>
                  console.warn('The study time setting could not be saved:', e)
                )
            }}
          />
        )}
      </SettingRow>
      {first.time && sitting && (
        <SettingRow
          title={t('settings.general.sitting_title')}
          description={t('settings.general.sitting_text')}
        >
          {(labelId) => (
            <div className="sitting-setting" aria-labelledby={labelId} role="group">
              <SittingSlider
                label={t('settings.general.sitting_title')}
                minutes={sitting.usual}
                onChange={(m) => setSitting(m, true)}
              />
              <b className="sitting-set">{t('lesson.sitting.min', { n: sitting.usual })}</b>
            </div>
          )}
        </SettingRow>
      )}
    </div>
  )
}
