import { useContext, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { SettingRow } from './SettingRow'

/** Settings › General: the first-time tour, run again from its first stop whenever he likes. */
export function TourSetting(): JSX.Element {
  const { t } = useTranslation()
  const { startTour } = useContext(FirstRunContext)
  return (
    <div className="setting-rows">
      <SettingRow
        title={t('settings.general.tour_title')}
        description={t('settings.general.tour_note')}
      >
        {() => (
          <button type="button" className="btn btn-quiet btn-small" onClick={startTour}>
            {t('settings.general.tour_button')}
          </button>
        )}
      </SettingRow>
    </div>
  )
}
