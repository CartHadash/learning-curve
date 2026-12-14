import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { usePersonas } from '../components/usePersonas'
import { Glyph } from '../components/icons'
import { personaGlyph } from '../components/glyphShapes'
import { OptionMenu, type MenuGroup } from '../components/menu/OptionMenu'
import { clean } from '../subjects/errors'
import { SettingRow } from '../settings/SettingRow'
import {
  joinStyle,
  lessonStyle,
  practiceStyle,
  type StyleEntry
} from '../../../core/personas/persona'

/**
 * Tutor personas in Settings › Personas (tutor personas design 2026-12-03, split into two choices
 * per mode in the fix round 2026-12-13): the voice and lesson shape new lessons start in, the
 * marking and pace new practice starts in, and his folder, where a new `.md` file becomes a voice.
 */
export function PersonaSettings(): JSX.Element | null {
  const { t } = useTranslation()
  const { list, reload } = usePersonas()
  const [error, setError] = useState<string | null>(null)
  if (!list) return null
  const lesson = lessonStyle(list.defaultId)
  const drill = practiceStyle(list.practiceDefaultId)

  const makeDefault = (id: string): void => {
    setError(null)
    void window.lc.invoke('personas:set-default', { id }).then(reload, (e: unknown) => {
      setError(clean(e))
    })
  }
  const openFolder = (): void => {
    setError(null)
    void window.lc
      .invoke('personas:open-folder', undefined)
      .catch((e: unknown) => setError(clean(e)))
  }

  const voices: MenuGroup[] = [true, false]
    .map((builtIn) => ({
      label: builtIn ? undefined : t('app.options.groups.yours'),
      options: list.entries
        .filter((p) => p.builtIn === builtIn)
        .map((p) => ({
          id: p.id,
          name: p.name,
          note: p.problem ?? (p.description || undefined),
          disabled: Boolean(p.problem),
          icon: <Glyph name={personaGlyph(p.id)} on={p.id === lesson.voice} />
        }))
    }))
    .filter((g) => g.options.length)
  const plain = (entries: StyleEntry[]): MenuGroup[] => [
    { options: entries.map((e) => ({ id: e.id, name: e.name, note: e.description })) }
  ]
  const row = (
    key: 'voice' | 'shape' | 'marker' | 'pace',
    groups: MenuGroup[],
    value: string,
    pick: (id: string) => string
  ): JSX.Element => (
    <SettingRow
      title={t(`library.personas.${key}`)}
      description={t(`library.personas.${key}_text`)}
    >
      {() => (
        <OptionMenu
          label={t(`library.personas.${key}`)}
          value={value}
          groups={groups}
          onChange={(id) => makeDefault(pick(id))}
        />
      )}
    </SettingRow>
  )

  return (
    <>
      <p className="setting-intro muted">{t('library.personas.intro')}</p>
      <div className="setting-rows">
        {row('voice', voices, lesson.voice ?? '', (id) => joinStyle(id, lesson.shape))}
        {row('shape', plain(list.shapes), lesson.shape, (id) =>
          joinStyle(lesson.voice ?? 'guided', id)
        )}
      </div>
      {drill && (
        <div className="setting-rows">
          {row('marker', plain(list.markers), drill.marker, (id) => joinStyle(id, drill.pace))}
          {row('pace', plain(list.paces), drill.pace, (id) => joinStyle(drill.marker, id))}
        </div>
      )}
      <div className="setting-rows">
        <SettingRow title={t('settings.personas_own')} description={t('library.personas.add_own')}>
          {() => (
            <button className="btn btn-quiet btn-small" onClick={openFolder}>
              {t('library.personas.open_folder')}
            </button>
          )}
        </SettingRow>
      </div>
      {error && <p className="setting-note error-text">{error}</p>}
    </>
  )
}
