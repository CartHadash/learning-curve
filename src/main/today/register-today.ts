/** Today: Toddle deadlines (the private calendar link is kept encrypted, like the bot token). */
import { powerMonitor, safeStorage } from 'electron'
import type { Db } from '../db/connection'
import { DeadlinesRepo } from '../db/deadlines-repo'
import { ProfileRepo } from '../db/profile-repo'
import type { MarksRepo } from '../db/marks-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { SettingsStore } from '../language/language-start'
import { tMain } from '../language/i18n'
import type { TurnUpdate } from '../../shared/ipc'
import { TodayService } from './today-service'
import { fetchCalendar, registerTodayHandlers } from './today-ipc'

export function registerToday(deps: {
  db: Db
  subjects: SubjectsRepo
  marks: MarksRepo
  sessions: SessionsRepo
  settings: SettingsStore
  emit: (u: TurnUpdate) => void
}): TodayService {
  const { db, settings: settingsStore, emit } = deps
  const toddleUrl = (): string | null => {
    const stored = settingsStore.get('toddle_url')
    if (!stored || !safeStorage.isEncryptionAvailable()) return null
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'))
    } catch {
      return null
    }
  }
  const todayService = new TodayService({
    subjects: deps.subjects,
    marks: deps.marks,
    sessions: deps.sessions,
    settings: settingsStore,
    toddleUrl,
    deadlines: new DeadlinesRepo(db),
    profile: () => new ProfileRepo(db).get()
  })
  registerTodayHandlers({
    today: todayService,
    saveToddleUrl: (url) => {
      if (!safeStorage.isEncryptionAvailable())
        throw new Error(tMain('main.app.secrets.no_keychain_link'))
      settingsStore.set('toddle_url', safeStorage.encryptString(url).toString('base64'))
    },
    clearToddleUrl: () => settingsStore.set('toddle_url', null),
    emit: () => emit({ sessionId: '', kind: 'today', data: null })
  })
  const refreshToddle = (): void =>
    void todayService
      .refreshToddle(fetchCalendar)
      .then(() => emit({ sessionId: '', kind: 'today', data: null }))
  setTimeout(refreshToddle, 5_000)
  setInterval(refreshToddle, 2 * 60 * 60 * 1000)
  // After waking, give the Wi-Fi a moment before asking Toddle.
  powerMonitor.on('resume', () => setTimeout(refreshToddle, 30_000))
  return todayService
}
