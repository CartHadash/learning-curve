import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { clean } from '../subjects/errors'
import { SettingRow } from '../settings/SettingRow'
import type { VisualSkillEntry } from '../../../core/engine/visual-skill'

const isList = (v: unknown): v is VisualSkillEntry[] => Array.isArray(v)

/**
 * The visual skills in Settings › Personas (visual skills Build B): the four built-ins, then his
 * own `.md` files, each with the line the tutor chooses by, or the reason one can't be used. The
 * list is read again whenever the window comes back, so a file he just saved in Finder appears
 * without a restart.
 */
export function VisualSkillSettings(): JSX.Element | null {
  const { t } = useTranslation()
  const [list, setList] = useState<VisualSkillEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(() => {
    void window.lc.invoke('visual-skills:list', undefined).then(
      (v) => {
        if (isList(v)) setList(v)
      },
      () => undefined
    )
  }, [])
  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])
  if (!list) return null

  const openFolder = (): void => {
    setError(null)
    void window.lc
      .invoke('visual-skills:open-folder', undefined)
      .catch((e: unknown) => setError(clean(e)))
  }
  const rows = (entries: VisualSkillEntry[]): JSX.Element[] =>
    entries.map((s) => (
      <SettingRow
        key={s.id}
        title={s.name}
        description={
          s.problem ? (
            <span className="error-text">
              {t('library.visual_skills.cant_use', { problem: s.problem })}
            </span>
          ) : (
            s.when
          )
        }
      />
    ))
  const mine = list.filter((s) => !s.builtIn)

  return (
    <section className="setting-group">
      <h2>{t('library.visual_skills.title')}</h2>
      <p className="setting-intro muted">{t('library.visual_skills.intro')}</p>
      <div className="setting-rows">{rows(list.filter((s) => s.builtIn))}</div>
      <h3>{t('library.visual_skills.yours')}</h3>
      <div className="setting-rows">
        {rows(mine)}
        <SettingRow
          title={t('library.visual_skills.add')}
          description={t(
            mine.length ? 'library.visual_skills.add_more' : 'library.visual_skills.none'
          )}
        >
          {() => (
            <button className="btn btn-quiet btn-small" onClick={openFolder}>
              {t('library.personas.open_folder')}
            </button>
          )}
        </SettingRow>
      </div>
      {error && <p className="setting-note error-text">{error}</p>}
    </section>
  )
}
