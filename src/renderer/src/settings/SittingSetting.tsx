import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from './SettingRow'
import { SittingSlider } from '../study/SittingSlider'
import { loadSitting, setSitting, useClock } from '../study/clock'

/** Settings › General: how long he usually sits (run 3). The lesson's sand clock times this. */
export function SittingSetting(): JSX.Element | null {
  const { t } = useTranslation()
  const { sitting } = useClock()
  useEffect(loadSitting, [])
  if (!sitting) return null
  return (
    <div className="setting-rows">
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
    </div>
  )
}
