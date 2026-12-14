import type { Db } from '../../src/main/db/connection'

/** Undoes version 39 (the mistake log), for tests that rebuild an older database. */
export function undo39(db: Db): void {
  db.exec('DROP TABLE slips')
}
