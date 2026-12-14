import type { Db } from '../../src/main/db/connection'
import { undo39 } from './undo-39'

/** Undoes versions 39 and 38 (the mistake log, retyped questions and their pictures), for tests that rebuild an older database. */
export function undo38(db: Db): void {
  undo39(db)
  for (const c of ['retype', 'show_as', 'has_figure', 'crop'])
    db.exec(`ALTER TABLE past_questions DROP COLUMN ${c}`)
}
