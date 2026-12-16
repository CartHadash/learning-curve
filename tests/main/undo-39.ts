import type { Db } from '../../src/main/db/connection'
import { undo40 } from './undo-40'

/** Undoes version 39 (the mistake log) and later, for tests that rebuild an older database. */
export function undo39(db: Db): void {
  undo40(db)
  db.exec('DROP TABLE slips')
}
