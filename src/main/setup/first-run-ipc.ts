/** IPC for the first-time tour and the exam-tool tabs (first-time tour design 2026-12-05). */
import { ipcMain } from 'electron'
import type { Channel, ExtraSwitch, ExtraTab, FirstRunState, Req, Res } from '../../shared/ipc'
import type { ProfileRepo } from '../db/profile-repo'
import { showExtras, tourShouldRun } from '../../core/profile/first-run'

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

const KEY: Record<ExtraTab, string> = { deadlines: 'show_deadlines', papers: 'show_papers' }
const SWITCHES: readonly ExtraSwitch[] = [
  'deadlines',
  'papers',
  'boundaries',
  'resume',
  'corner',
  'time'
]

const flag = (raw: string | null): boolean | null =>
  raw === '1' ? true : raw === '0' ? false : null

/**
 * His stored choice about one exam-tool tab: `null` when he has never made one. Before the two
 * tabs had their own switches there was one for both (`exam_tools`), which still counts for a tab
 * he hasn't chosen on its own.
 */
export function tabChoice(settings: Settings, tab: ExtraTab): boolean | null {
  return flag(settings.get(KEY[tab])) ?? flag(settings.get('exam_tools'))
}

/** Study time is on until he switches it off in Settings › General. */
export function studyTimeOn(settings: Settings): boolean {
  return settings.get('show_time') !== '0'
}

/** Whether a tab shows: his choice, else the default for his programme. */
export function tabShown(profile: ProfileRepo, settings: Settings, tab: ExtraTab): boolean {
  return showExtras(profile.get(), tabChoice(settings, tab))
}

function state(profile: ProfileRepo, settings: Settings): FirstRunState {
  return {
    tour: tourShouldRun(profile.get(), settings.get('tour_done') === '1'),
    deadlines: tabShown(profile, settings, 'deadlines'),
    papers: tabShown(profile, settings, 'papers'),
    boundaries: settings.get('show_boundaries') === '1',
    // The start screen's parts show until he switches them off.
    resume: settings.get('show_resume') !== '0',
    corner: settings.get('show_corner') !== '0',
    time: studyTimeOn(settings)
  }
}

export function registerFirstRunHandlers(deps: {
  profile: ProfileRepo
  settings: Settings
  /** Tells every open window a switch changed, so each shows it without a reload. */
  changed?: () => void
}): void {
  handle('firstrun:get', () => state(deps.profile, deps.settings))
  handle('firstrun:tour-done', () => {
    deps.settings.set('tour_done', '1')
  })
  handle('firstrun:set-tab', (p) => {
    if (!p || !SWITCHES.includes(p.tab))
      throw new Error('tab must be deadlines, papers, boundaries, resume, corner or time')
    if (typeof p.on !== 'boolean') throw new Error('on must be true or false')
    deps.settings.set(
      p.tab === 'deadlines' || p.tab === 'papers' ? KEY[p.tab] : `show_${p.tab}`,
      p.on ? '1' : '0'
    )
    deps.changed?.()
    return state(deps.profile, deps.settings)
  })
}
