/**
 * The start screen's margin notes and "This week", the Appearance settings, and the graph's "last
 * opened" mark (start screen and living graph design 2026-12-04).
 */
import { ipcMain } from 'electron'
import type { Appearance, AppearanceChange, Channel, Req, Res, ThemeChoice } from '../../shared/ipc'
import { readLookChoice, type LookChoice } from '../../shared/look'
import type { GraphRepo } from '../db/graph-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { ReviewsRepo } from '../db/reviews-repo'
import type { TodayView } from '../../core/today/view'
import {
  addThrown,
  isThrowKey,
  pickOwnNotes,
  readThrown,
  throwKey,
  type OwnNote
} from '../../core/home/own-notes'
import { weekOf, type WeekDay } from '../../core/home/week'
import type { StudyClock } from '../study/study-clock'
import { isSitting } from '../../core/study/sitting'
import { startOfDay } from '../../core/common/dates'
import { TOPICS, type Topic } from '../../core/home/topics'
import { addDays } from '../../core/review/schedule'

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }

export interface HomeDeps {
  graph: GraphRepo
  sessions: SessionsRepo
  reviews: ReviewsRepo
  today: { get(today: string): Pick<TodayView, 'mistakes' | 'deadlines'> }
  /** Whether the Deadlines tab is shown; when not, no deadline note either. */
  deadlines: () => boolean
  /** The study clock: minutes studied each day, and whether he is studying now. */
  study?: StudyClock
  /** Where the notes he threw away are kept (`home.thrown`); without it nothing is skipped. */
  settings?: Settings
}

const THROWN = 'home.thrown'

/** His own notes and this week's days, for `today` (YYYY-MM-DD). */
export function homeNotes(
  deps: HomeDeps,
  today: string
): { own: OwnNote[]; week: WeekDay[]; studying: boolean; thrown: string[] } {
  const thrown = readThrown(deps.settings?.get(THROWN) ?? null)
  const gone = new Set(thrown)
  const areas = new Map(deps.graph.areas().map((a) => [a.id, a.name]))
  const fading = deps.reviews
    .fading(today)
    .filter((id) => !gone.has(throwKey({ kind: 'fading', ideaId: id, name: '', area: null })))
    .slice(0, 1)
    .flatMap((id) => {
      const idea = deps.graph.get(id)
      if (!idea) return []
      return [
        {
          id,
          name: idea.name ?? idea.text,
          area: idea.areaId == null ? null : (areas.get(idea.areaId) ?? null)
        }
      ]
    })
  const view = deps.today.get(today)
  // A thrown note makes way for the next one of its kind.
  const own = pickOwnNotes({
    fading,
    mistakes: view.mistakes.filter((m) => !gone.has(throwKey({ kind: 'mistake', ...m }))),
    deadlines: (deps.deadlines() ? view.deadlines : []).filter(
      (d) =>
        !gone.has(throwKey({ kind: 'deadline', key: d.key, title: '', due: d.due, colour: null }))
    ),
    today
  })
  const monday = weekOf(today, [], [])[0].day
  const from = startOfDay(monday)
  const to = startOfDay(addDays(monday, 7))
  const week = weekOf(
    today,
    deps.sessions.createdBetween(from, to),
    deps.graph.createdBetween(from, to),
    deps.sessions.answersBetween(from, to),
    deps.study?.minutesBetween(monday, addDays(monday, 7))
  )
  return {
    own,
    week,
    studying: deps.study?.view().studying ?? false,
    thrown: thrown.filter((k) => k.startsWith('q:'))
  }
}

const KNOWN = new Set<string>(TOPICS)
const coversAll = (list: readonly string[], all: readonly string[]): boolean =>
  all.every((t) => list.includes(t))
const THEMES = new Set<string>(['system', 'light', 'dark'])

export function readAppearance(settings: Settings): Appearance {
  let topics: Topic[] | null = null
  try {
    const raw = settings.get('home_notes_topics')
    const list = raw ? (JSON.parse(raw) as unknown) : null
    if (Array.isArray(list)) {
      const kept = list.filter((t): t is Topic => typeof t === 'string' && KNOWN.has(t))
      topics = kept.length ? kept : null
    }
  } catch {
    topics = null
  }
  return {
    notes: settings.get('home_notes') !== 'off',
    motion: settings.get('home_notes_motion') !== 'off',
    topics,
    theme: readTheme(settings),
    look: readLook(settings),
    solid: settings.get('solid_surfaces') === '1',
    sounds: settings.get('sounds') !== 'off',
    soundVolume: readSoundVolume(settings)
  }
}

/** How loud the button sounds are, 0 to 100; nothing stored, or anything damaged, is 30. */
export const DEFAULT_SOUND_VOLUME = 30
function readSoundVolume(settings: Settings): number {
  const raw = settings.get('sound_volume')
  const n = raw === null ? Number.NaN : Number(raw)
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : DEFAULT_SOUND_VOLUME
}

/** The stored look; nothing stored, or anything damaged, is the look the app first opens with. */
export function readLook(settings: Settings): LookChoice {
  try {
    const raw = settings.get('app_look')
    return readLookChoice(raw ? (JSON.parse(raw) as unknown) : null)
  } catch {
    return readLookChoice(null)
  }
}

/**
 * The stored theme. With nothing stored (or anything unknown) the app is dark: the look it opens
 * with is the plain dark one (his decision, 2026-12-13). "System" follows the Mac once he picks it.
 */
export function readTheme(settings: Settings): ThemeChoice {
  const raw = settings.get('app_theme')
  return raw === 'light' || raw === 'system' ? raw : 'dark'
}

/** Stores what he changed; unknown topics are dropped and an empty list means every topic. */
export function writeAppearance(settings: Settings, p: AppearanceChange): Appearance {
  if (typeof p.notes === 'boolean') settings.set('home_notes', p.notes ? null : 'off')
  if (typeof p.motion === 'boolean') settings.set('home_notes_motion', p.motion ? null : 'off')
  if (typeof p.solid === 'boolean') settings.set('solid_surfaces', p.solid ? '1' : null)
  if (typeof p.sounds === 'boolean') settings.set('sounds', p.sounds ? null : 'off')
  if (typeof p.soundVolume === 'number')
    settings.set(
      'sound_volume',
      String(
        Number.isNaN(p.soundVolume) ? 0 : Math.min(100, Math.max(0, Math.round(p.soundVolume)))
      )
    )
  if (typeof p.theme === 'string' && THEMES.has(p.theme)) settings.set('app_theme', p.theme)
  if (p.topics === null) settings.set('home_notes_topics', null)
  else if (Array.isArray(p.topics)) {
    const kept = [...new Set(p.topics.filter((t) => typeof t === 'string' && KNOWN.has(t)))]
    // Every topic ticked is stored as "all", so a topic added later is ticked too.
    const all = !kept.length || coversAll(kept, TOPICS)
    settings.set('home_notes_topics', all ? null : JSON.stringify(kept))
  }
  // Only what he changed arrives; the rest stays as stored, and the whole is checked again.
  if (typeof p.look === 'object' && p.look !== null)
    settings.set('app_look', JSON.stringify(readLookChoice({ ...readLook(settings), ...p.look })))
  return readAppearance(settings)
}

/** What `appearance:set` does: store it, and tell the app when the theme was a valid choice. */
export function setAppearance(
  settings: Settings,
  p: AppearanceChange,
  applyTheme: (t: ThemeChoice) => void
): Appearance {
  const out = writeAppearance(settings, p)
  // A new gradient changes the window's backdrop too, which the same call repaints.
  const look = typeof p.look === 'object' && p.look !== null
  if ((typeof p.theme === 'string' && THEMES.has(p.theme)) || look) applyTheme(out.theme)
  return out
}

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerHomeHandlers(
  deps: HomeDeps & {
    settings: Settings
    localToday: () => string
    applyTheme: (t: ThemeChoice) => void
  }
): void {
  handle('home:notes', () => homeNotes(deps, deps.localToday()))
  handle('home:throw', (p) => {
    const key = typeof p === 'object' && p !== null ? (p as { key?: unknown }).key : null
    if (!isThrowKey(key)) throw new Error('home:throw: not a note key')
    deps.settings.set(THROWN, JSON.stringify(addThrown(readThrown(deps.settings.get(THROWN)), key)))
  })
  const clock = deps.study
  if (clock) {
    // A lesson names itself, so its own seconds come back too.
    const lesson = (p: unknown): string | undefined => {
      const id =
        typeof p === 'object' && p !== null ? (p as { sessionId?: unknown }).sessionId : null
      return typeof id === 'string' && id ? id.slice(0, 100) : undefined
    }
    handle('study:state', (p) => clock.view(lesson(p)))
    handle('study:beat', (p) => clock.beat(lesson(p)))
    handle('study:set-sitting', (p) => {
      const o = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>
      if (!isSitting(o.minutes)) throw new Error('sitting: not a time on the slider')
      return o.usual === true ? clock.setUsual(o.minutes) : clock.setSitting(o.minutes)
    })
  }
  handle('appearance:get', () => readAppearance(deps.settings))
  handle('appearance:set', (p) =>
    setAppearance(deps.settings, p && typeof p === 'object' ? p : {}, deps.applyTheme)
  )
  handle('graph:seen', () => {
    deps.settings.set('graph_seen_at', new Date().toISOString())
  })
}
