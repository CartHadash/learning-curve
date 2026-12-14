import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { TOPICS, type Topic } from '../../../core/home/topics'
import { LESSON_SIZES } from '../../../core/lesson/lesson-size'
import type { ThemeChoice } from '../../../shared/ipc'
import { readLookChoice, type LookChoice } from '../../../shared/look'
import { useAppearance } from '../home/useAppearance'
import { useLessonSize } from '../lesson/useLessonSize'
import { applyLook } from '../look/apply'
import { SettingRow, Switch } from './SettingRow'
import { YourLook } from './YourLook'

const THEMES: ThemeChoice[] = ['system', 'light', 'dark']

/**
 * Settings › Appearance (start screen and living graph design 2026-12-04): whether the start
 * screen shows its margin notes, whether they move, and which topics the questions come from.
 * The lesson text size moved here from the lesson's ⋯ menu on 2026-12-06 (his feedback). "Your
 * look" (gradient, fonts, sand) joined on 2026-12-11, right under the theme it belongs with.
 */
export function AppearanceSettings(): JSX.Element | null {
  const { t } = useTranslation()
  const { value, set } = useAppearance()
  const [size, setSize] = useLessonSize()
  if (!value) return null

  // No choice stored means every topic.
  const chosen = new Set<Topic>(value.topics ?? TOPICS)
  const toggle = (topic: Topic, on: boolean): void => {
    const next = TOPICS.filter((x) => (x === topic ? on : chosen.has(x)))
    if (next.length === 0) return
    void set({ topics: next })
  }

  // Anything not a valid look (an older stored value, a test's short answer) is the first-open one.
  const look = readLookChoice(value.look)
  const changeLook = (p: Partial<LookChoice>): void => {
    // On the page at once, so a dragged slider is followed without waiting for the store.
    applyLook({ ...look, ...p })
    void set({ look: p })
  }

  return (
    <div className="appearance">
      <div className="setting-rows">
        <SettingRow
          title={t('settings.appearance.theme')}
          description={t('settings.appearance.theme_text')}
        >
          {(labelId) => (
            <div className="text-size language-choice" role="radiogroup" aria-labelledby={labelId}>
              {THEMES.map((id) => (
                <label key={id} className="text-size-option" data-selected={value.theme === id}>
                  <input
                    type="radio"
                    name="app-theme"
                    checked={value.theme === id}
                    onChange={() => void set({ theme: id })}
                  />
                  {t(`settings.appearance.theme_${id}`)}
                </label>
              ))}
            </div>
          )}
        </SettingRow>
        <YourLook value={look} onChange={changeLook} part="dot" />
        <SettingRow
          title={t('settings.appearance.text_size')}
          description={t('settings.appearance.text_size_text')}
        >
          {(labelId) => (
            <div className="text-size language-choice" role="radiogroup" aria-labelledby={labelId}>
              {LESSON_SIZES.map((s) => (
                <label key={s.id} className="text-size-option" data-selected={size === s.id}>
                  <input
                    type="radio"
                    name="lesson-text-size"
                    checked={size === s.id}
                    onChange={() => setSize(s.id)}
                  />
                  {t(`settings.appearance.size_${s.id}`)}
                </label>
              ))}
            </div>
          )}
        </SettingRow>
        <SettingRow
          title={t('settings.appearance.solid')}
          description={t('settings.appearance.solid_text')}
        >
          {(labelId) => (
            <Switch
              checked={value.solid}
              labelledBy={labelId}
              onChange={(on) => void set({ solid: on })}
            />
          )}
        </SettingRow>
        <SettingRow
          title={t('settings.appearance.notes')}
          description={t('settings.appearance.notes_text')}
        >
          {(labelId) => (
            <Switch
              checked={value.notes}
              labelledBy={labelId}
              onChange={(on) => void set({ notes: on })}
            />
          )}
        </SettingRow>
        <SettingRow
          title={t('settings.appearance.motion')}
          description={t('settings.appearance.motion_text')}
        >
          {(labelId) => (
            <Switch
              checked={value.motion}
              disabled={!value.notes}
              labelledBy={labelId}
              onChange={(on) => void set({ motion: on })}
            />
          )}
        </SettingRow>
        <SettingRow
          title={t('settings.appearance.topics')}
          description={t('settings.appearance.topics_text')}
        >
          {() => (
            <div className="topic-choice">
              {TOPICS.map((topic) => {
                const on = chosen.has(topic)
                return (
                  <label key={topic} className="topic-chip" data-on={on}>
                    <input
                      type="checkbox"
                      checked={on}
                      // The last one stays: questions need at least one topic to come from.
                      disabled={on && chosen.size === 1}
                      onChange={(e) => toggle(topic, e.target.checked)}
                    />
                    {t(`home.topics.${topic}`)}
                  </label>
                )
              })}
            </div>
          )}
        </SettingRow>
      </div>
      <MoreLooks look={look} onChange={changeLook} />
    </div>
  )
}

/**
 * The choices behind the plain default: gradients, fonts and sand, shut until asked for. Open
 * from the start when a gradient is already in use, so what is on screen can be found.
 */
function MoreLooks(props: {
  look: LookChoice
  onChange: (p: Partial<LookChoice>) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [open, setOpen] = useState(() => props.look.gradient !== 'plain')
  return (
    <details className="fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="fold-name">{t('settings.appearance.more_looks')}</span>
      </summary>
      <div className="fold-body">
        <div className="setting-rows">
          <YourLook value={props.look} onChange={props.onChange} part="more" />
        </div>
      </div>
    </details>
  )
}
