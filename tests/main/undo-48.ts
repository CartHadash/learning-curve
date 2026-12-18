import type { Db } from '../../src/main/db/connection'

/** Undoes version 48 (a check's re-mark by the tutor), for tests that rebuild an older database. */
export function undo48(db: Db): void {
  db.exec('ALTER TABLE checks DROP COLUMN regrade')
}
