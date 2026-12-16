import { useContext, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ExtraSwitch } from '../../../shared/ipc'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { SettingRow, Switch } from './SettingRow'

/**
 * Settings › General, "What's shown": the Deadlines tab, the Papers tab and the grade boundaries
 * on a subject's page, then the start screen's Continue line and week mark, each with its own
 * switch.
 */
export function ExtrasSetting(): JSX.Element {
  const { t } = useTranslation()
  const first = useContext(FirstRunContext)
  const row = (tab: Exclude<ExtraSwitch, 'time'>): JSX.Element => (
    <SettingRow
      key={tab}
      title={t(`settings.${tab}_tab`)}
      description={t(`settings.${tab}_tab_text`)}
    >
      {(labelId) => (
        <Switch
          checked={first[tab]}
          labelledBy={labelId}
          onChange={(on) => {
            first
              .setTab(tab, on)
              .catch((e: unknown) => console.warn(`The ${tab} setting could not be saved:`, e))
          }}
        />
      )}
    </SettingRow>
  )
  return (
    <section className="setting-group">
      <h2>{t('settings.shown_title')}</h2>
      <h3>{t('settings.shown_tabs')}</h3>
      <div className="setting-rows">
        {(['deadlines', 'papers', 'boundaries'] as const).map(row)}
      </div>
      <h3>{t('settings.shown_start')}</h3>
      <div className="setting-rows">{(['resume', 'corner'] as const).map(row)}</div>
    </section>
  )
}
