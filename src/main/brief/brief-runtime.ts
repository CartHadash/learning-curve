/**
 * The pieces the daily brief needs, shared by the open app and the hidden --brief run: the
 * settings store, the encrypted secrets, the brief service and its LaunchAgent.
 */
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, Notification, safeStorage } from 'electron'
import type { Db } from '../db/connection'
import { SubjectsRepo } from '../db/subjects-repo'
import { MarksRepo } from '../db/marks-repo'
import { SessionsRepo } from '../db/sessions-repo'
import { DeadlinesRepo } from '../db/deadlines-repo'
import { GraphRepo } from '../db/graph-repo'
import { ReviewsRepo } from '../db/reviews-repo'
import { ProfileRepo } from '../db/profile-repo'
import { showExtras } from '../../core/profile/first-run'
import { tabChoice } from '../setup/first-run-ipc'
import { readLearningOrEmpty } from './learning-source'
import { TodayService } from '../today/today-service'
import { fetchCalendar, localToday } from '../today/today-ipc'
import { TelegramClient } from '../telegram/telegram-client'
import { BriefService } from './brief-service'
import { keepUntilClosed, REFRESH_TIMEOUT_MS, TELEGRAM_TIMEOUT_MS } from './hidden-run'
import {
  agentFor,
  install,
  removeOldLabelAgents,
  removeStaleAgents,
  uninstall
} from './launch-agent'
import { tMain } from '../language/i18n'

export type SettingsStore = {
  get(key: string): string | null
  set(key: string, value: string | null): void
}

export function settingsStore(db: Db): SettingsStore {
  return {
    get: (key) =>
      (
        db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
          { value: string } | undefined
      )?.value ?? null,
    set: (key, value) => {
      if (value === null) db.prepare('DELETE FROM settings WHERE key = ?').run(key)
      else
        db.prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
        ).run(key, value)
    }
  }
}

/** A secret stored encrypted (Keychain-backed), or null when absent or unreadable. */
export function readSecret(store: SettingsStore, key: string): string | null {
  const stored = store.get(key)
  if (!stored || !safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return null
  }
}

/** Notifications still showing, held so they aren't collected while he may yet click them. */
const live = new Set<Notification>()

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))])

/** The brief service over his data. `onNotifyClick` brings the app forward when it is open. */
export function makeBrief(
  db: Db,
  opts: { onNotifyClick?: () => void; today?: TodayService } = {}
): BriefService {
  const store = settingsStore(db)
  const today =
    opts.today ??
    new TodayService({
      subjects: new SubjectsRepo(db),
      marks: new MarksRepo(db),
      sessions: new SessionsRepo(db),
      settings: store,
      toddleUrl: () => readSecret(store, 'toddle_url'),
      deadlines: new DeadlinesRepo(db),
      profile: () => new ProfileRepo(db).get()
    })
  const graph = new GraphRepo(db)
  const reviews = new ReviewsRepo(db)
  const sessions = new SessionsRepo(db)
  const profile = new ProfileRepo(db)
  // The exam countdown and due dates belong to the Deadlines tab.
  const examTools = (): boolean => showExtras(profile.get(), tabChoice(store, 'deadlines'))
  return new BriefService({
    settings: store,
    today: () => today.get(localToday()),
    learning: () => readLearningOrEmpty({ graph, reviews, sessions, examTools }, localToday()),
    refresh: async () => {
      // Toddle only matters to the exam tools.
      if (!examTools()) return
      await withTimeout(today.refreshToddle(fetchCalendar), REFRESH_TIMEOUT_MS)
    },
    notify: (title, body) => {
      if (!Notification.isSupported()) throw new Error(tMain('main.brief.runtime.no_notifications'))
      const n = keepUntilClosed(new Notification({ title, body }), live)
      if (opts.onNotifyClick) n.on('click', opts.onNotifyClick)
      n.show()
    },
    // Read at each send, so a bot linked (or unlinked) since start-up counts.
    telegram: () => {
      const chat = store.get('tg_chat')
      if (!chat || !store.get('tg_token')) return null
      return async (text: string) => {
        const token = readSecret(store, 'tg_token')
        if (!token) throw new Error(tMain('main.brief.runtime.token_unreadable'))
        const done = await withTimeout(
          new TelegramClient(token).send(Number(chat), text).then(() => true),
          TELEGRAM_TIMEOUT_MS
        )
        if (!done) throw new Error(tMain('main.brief.runtime.telegram_timeout'))
      }
    }
  })
}

const launchctl = (args: string[]): Promise<void> =>
  new Promise((resolve, reject) =>
    execFile('/bin/launchctl', args, (e) => (e ? reject(e) : resolve()))
  )

/**
 * Clears brief jobs left under the old app id's label and those of data folders that are gone
 * (deleted test copies). `dir` is ~/Library/LaunchAgents unless a test passes another.
 */
export async function clearStaleAgents(
  dir = join(homedir(), 'Library', 'LaunchAgents'),
  run: (args: string[]) => Promise<void> = launchctl
): Promise<string[]> {
  const o = { dir, uid: process.getuid?.() ?? 501, run }
  const old = await removeOldLabelAgents(o).catch(() => [])
  const stale = await removeStaleAgents(o).catch(() => [])
  return [...old, ...stale]
}

/** Installs or removes the LaunchAgent to match the brief's settings. */
export async function syncAgent(brief: BriefService, dataDir: string): Promise<void> {
  const s = brief.settings()
  const agent = agentFor({
    dataDir,
    defaultDataDir: join(app.getPath('appData'), 'Learning Curve'),
    packaged: app.isPackaged,
    execPath: process.execPath,
    appPath: app.getAppPath()
  })
  const base = {
    dir: join(homedir(), 'Library', 'LaunchAgents'),
    loaded: () =>
      launchctl(['print', `gui/${process.getuid?.() ?? 501}/${agent.label}`]).then(
        () => true,
        () => false
      ),
    label: agent.label,
    uid: process.getuid?.() ?? 501,
    run: launchctl
  }
  if (!s.on) return uninstall(base)
  const [hour, minute] = s.time.split(':').map(Number)
  return install({ ...base, args: agent.args, hour, minute })
}
