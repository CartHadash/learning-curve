import type { Db } from '../../src/main/db/connection'

/** Undoes version 47 (the code language a lesson teaches), for tests that rebuild an older database. */
export function undo47(db: Db): void {
  db.exec('ALTER TABLE sessions DROP COLUMN code_language')
}
