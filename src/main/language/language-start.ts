/**
 * Sets the app's language up the moment the database opens, before anything writes text he may
 * read later (a note on a run cut off by the last quit, the morning brief's Telegram message).
 */
import type { Db } from '../db/connection'
import { setMainI18n } from './i18n'
import { LanguageState } from './language'

export type SettingsStore = {
  get(key: string): string | null
  set(key: string, value: string | null): void
}

/** The `settings` table as a key–value store; `null` deletes the key. */
export function dbSettings(db: Db): SettingsStore {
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

/** His language (or the Mac's), with main-process text switched to it from this line on. */
export function startLanguage(db: Db, locale: string): LanguageState {
  const language = new LanguageState(dbSettings(db), locale)
  setMainI18n(language.i18n)
  return language
}
