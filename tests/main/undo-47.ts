import type { Db } from '../../src/main/db/connection'
import { undo48 } from './undo-48'

/** Undoes version 47 (the code language a lesson teaches) and 48, for tests that rebuild an older database. */
export function undo47(db: Db): void {
  undo48(db)
  db.exec('ALTER TABLE sessions DROP COLUMN code_language')
}
