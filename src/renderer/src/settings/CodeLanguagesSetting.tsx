import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { LANGUAGES, type KitId } from '../../../core/code/languages'
import type { KitStatus } from '../../../core/code/kit-status'
import { KIT_EVENT } from '../../../shared/ipc'
import { KitProgress } from '../lesson/KitProgress'
import { SettingRow } from './SettingRow'

/** Kits the app can download, and so remove again. */
const DOWNLOADS: KitId[] = ['rust', 'java', 'dotnet']

/**
 * Settings › General: Programming languages (code languages design 2026-12-15). Each language
 * that runs, with where its tools come from: the app's own ("Ready"), the Mac's own, or not
 * installed yet, with Install, and Remove for the app's own copies.
 */
export function CodeLanguagesSetting(): JSX.Element {
  const { t } = useTranslation()
  const [kits, setKits] = useState<Partial<Record<KitId, KitStatus>>>({})
  useEffect(() => {
    let live = true
    void window.lc.invoke('code:kits', undefined).then((list) => {
      if (live && list) setKits(Object.fromEntries(list.map((s) => [s.kit, s])))
    })
    const off = window.lc.on(KIT_EVENT, (s) => setKits((k) => ({ ...k, [s.kit]: s })))
    return () => {
      live = false
      off()
    }
  }, [])
  const act = async (channel: 'code:install' | 'code:remove', kit: KitId): Promise<void> => {
    const s = await window.lc.invoke(channel, { kit })
    if (s) setKits((k) => ({ ...k, [kit]: s }))
  }

  return (
    <section className="setting-group">
      <h2>{t('settings.general.code_title')}</h2>
      <p className="setting-desc">{t('settings.general.code_text')}</p>
      <div className="setting-rows">
        {LANGUAGES.filter((l) => l.kit).map((l) => {
          const s = l.kit ? kits[l.kit] : undefined
          const state = s?.state
          const note =
            state === 'installing' && s ? (
              <KitProgress status={s} language={l.label} />
            ) : state === 'missing' && l.kit === 'xcode' ? (
              `${t('settings.general.code_missing')}. ${t('settings.general.code_apple')}`
            ) : state === 'missing' && s?.error ? (
              `${t('settings.general.code_missing')}. ${t('settings.general.code_failed')}`
            ) : state ? (
              t(`settings.general.code_${state}`)
            ) : (
              ' '
            )
          return (
            <SettingRow key={l.id} title={l.label} description={note}>
              {() =>
                s && l.kit ? (
                  <span className="code-kit-actions">
                    {state === 'missing' && (l.kit === 'xcode' || DOWNLOADS.includes(l.kit)) && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-small"
                        onClick={() => void act('code:install', l.kit!)}
                      >
                        {t('settings.general.code_install')}
                      </button>
                    )}
                    {s.own && state !== 'installing' && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-small"
                        onClick={() => void act('code:remove', l.kit!)}
                      >
                        {t('settings.general.code_remove')}
                      </button>
                    )}
                  </span>
                ) : null
              }
            </SettingRow>
          )
        })}
      </div>
    </section>
  )
}
