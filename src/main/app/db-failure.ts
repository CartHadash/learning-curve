/**
 * When his data can't be opened at launch (a damaged or unreadable database, or one made by a
 * newer version of the app), the app says so and offers his data folder instead of starting
 * with no window and no word (found in the 2026-12-17 bug hunt). Nothing is moved or deleted.
 */
import { NewerDatabaseError } from '../db/migrations'
import { tMain } from '../language/i18n'

export interface DbFailureText {
  message: string
  detail: string
  buttons: [show: string, quit: string]
}

/** What the dialog says for this error. */
export function dbFailureText(error: unknown): DbFailureText {
  const newer = error instanceof NewerDatabaseError
  const reason = error instanceof Error ? error.message : String(error)
  return {
    message: tMain(newer ? 'main.app.db_failed.newer_title' : 'main.app.db_failed.title'),
    detail: newer
      ? tMain('main.app.db_failed.newer_detail')
      : tMain('main.app.db_failed.detail', { reason }),
    buttons: [tMain('main.app.db_failed.show'), tMain('main.app.db_failed.quit')]
  }
}
