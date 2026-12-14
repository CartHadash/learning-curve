import type { Db } from '../../src/main/db/connection'
import { undo38 } from './undo-38'

/** Undoes versions 38 and 37 (file jobs and bank columns), for tests that rebuild an older database. */
export function undo37(db: Db): void {
  undo38(db)
  db.exec('DROP TABLE file_jobs')
  db.exec('ALTER TABLE past_papers DROP COLUMN kind')
  for (const c of ['source_key', 'session', 'level', 'scheme_pages', 'use_count', 'last_used_at'])
    db.exec(`ALTER TABLE past_questions DROP COLUMN ${c}`)
}
