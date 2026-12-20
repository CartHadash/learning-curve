import { SittingSetting } from './SittingSetting'
import { ProjectSettings } from './ProjectSettings'
import { DictationSetting } from './DictationSetting'
import { CodeLanguagesSetting } from './CodeLanguagesSetting'
import { useContext, useEffect, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { BriefSettings } from '../today/BriefSettings'
import { TelegramCard } from '../inbox/TelegramCard'
import { LanguageSettings } from '../library/LanguageSettings'
import { LibraryFolders } from '../library/LibraryFolders'
import { PersonaSettings } from '../library/PersonaSettings'
import { VisualSkillSettings } from '../library/VisualSkillSettings'
import { ToddleSettings } from '../library/ToddleSettings'
import { YourData } from '../library/YourData'
import { AiChooser } from '../ai/AiChooser'
import { AppearanceSettings } from './AppearanceSettings'
import { Guide } from '../guide/Guide'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { ExtrasSetting } from './ExtrasSetting'
import { PictureSetting } from './PictureSetting'
import { SoundSettings } from './SoundSettings'
import { TourSetting } from './TourSetting'
import { UpdateSetting } from './UpdateSetting'
import { Glyph } from '../components/icons'
import type { GlyphName } from '../components/glyphShapes'
import { SETTINGS_SECTIONS, type SettingsSection } from './sections'
import './settings.css'

/** Each section's icon, from the app's own "line and dot" family. */
const ICON: Record<SettingsSection, GlyphName> = {
  general: 'settings',
  ai: 'ai',
  appearance: 'appearance',
  sound: 'sound',
  personas: 'personas',
  inbox: 'inbox',
  connections: 'connections',
  brief: 'brief',
  folders: 'folders',
  data: 'data',
  guide: 'guide'
}

/**
 * The Settings tab (Settings tab design 2026-12-04), laid out like Claude's own settings: the
 * sections on the left, the chosen one on the right. Inbox brings its own screen (and its own
 * heading); every other section is titled here.
 */
export function SettingsScreen(props: {
  section: SettingsSection
  onSection: (s: SettingsSection) => void
  inboxCount: number
  inbox: ReactNode
}): JSX.Element {
  const { t } = useTranslation()
  const name = (s: SettingsSection): string => t(`settings.sections.${s}`)
  const own = props.section === 'inbox'

  return (
    <div className="settings-frame">
      <div className="settings">
        <nav className="settings-nav" aria-label={t('settings.title')}>
          {SETTINGS_SECTIONS.map((s) => {
            const count = s === 'inbox' ? props.inboxCount : 0
            return (
              <button
                key={s}
                className="settings-nav-item"
                aria-current={props.section === s ? 'page' : undefined}
                aria-label={
                  count ? t('app.sidebar.tab_with_new', { label: name(s), n: count }) : undefined
                }
                onClick={() => props.onSection(s)}
              >
                <Glyph name={ICON[s]} className="settings-icon" on={props.section === s} />
                <span className="settings-nav-name">{name(s)}</span>
                {count > 0 && (
                  <span className="settings-nav-count" aria-hidden="true">
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>
        <div className="settings-pane" data-section={props.section}>
          {!own && <h1>{name(props.section)}</h1>}
          {/* The list stays mounted as he moves between sections (focus stays in it); only the pane
            changes, and a section that fails doesn't take the others with it. */}
          <ErrorBoundary key={props.section}>
            <Section section={props.section} inbox={props.inbox} />
          </ErrorBoundary>
        </div>
      </div>
    </div>
  )
}

function Section(props: { section: SettingsSection; inbox: ReactNode }): JSX.Element {
  switch (props.section) {
    case 'general':
      return (
        <>
          <LanguageSettings />
          <SittingSetting />
          <DictationSetting />
          <ExtrasSetting />
          <ProjectSettings />
          <CodeLanguagesSetting />
          <UpdateSetting />
          <TourSetting />
        </>
      )
    case 'ai':
      return <AiChooser claudeStatus />
    case 'appearance':
      return <AppearanceSettings />
    case 'sound':
      return <SoundSettings />
    case 'personas':
      return (
        <>
          <PersonaSettings />
          <VisualSkillSettings />
        </>
      )
    case 'inbox':
      return <>{props.inbox}</>
    case 'connections':
      return <Connections />
    case 'brief':
      return <BriefSettings />
    case 'folders':
      return (
        <>
          <LibraryFolders />
          <PictureSetting />
        </>
      )
    case 'data':
      return <YourData />
    case 'guide':
      return <Guide />
  }
}

/** Settings › Connections: every optional link to something outside the app, each on its own. */
function Connections(): JSX.Element {
  const { t } = useTranslation()
  const { deadlines } = useContext(FirstRunContext)
  const school = useSchoolSettings()
  return (
    <div className="connections">
      {school && (
        <section className="connection">
          <h2>{t('settings.connections.toddle')}</h2>
          {deadlines ? (
            <ToddleSettings />
          ) : (
            <p className="muted">{t('settings.connections.toddle_off')}</p>
          )}
        </section>
      )}
      <section className="connection">
        <h2>{t('settings.connections.telegram')}</h2>
        <TelegramCard />
      </section>
    </div>
  )
}

/**
 * Whether Toddle and the exam countdown belong in Settings: the learner has a school subject
 * (the catalogue is IB; learning tracks don't count, removed subjects are already left out),
 * or has already connected Toddle or set an exam date. While that is being read, or if it can't
 * be read, they stay shown rather than vanish.
 */
function useSchoolSettings(): boolean {
  const [school, setSchool] = useState(true)
  useEffect(() => {
    let live = true
    void Promise.all([
      window.lc.invoke('subjects:list', undefined),
      window.lc.invoke('today:get', undefined)
    ]).then(
      ([subjects, today]) => {
        if (!live || !Array.isArray(subjects)) return
        setSchool(
          subjects.some((s) => !s.track) || !!today?.toddle.connected || !!today?.examDateSet
        )
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])
  return school
}
