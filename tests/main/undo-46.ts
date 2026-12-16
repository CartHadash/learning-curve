import type { Db } from '../../src/main/db/connection'
import { undo47 } from './undo-47'

/** Undoes version 46 (a lesson conversation's starting context) and 47, for tests that rebuild an older database. */
export function undo46(db: Db): void {
  undo47(db)
  db.exec('ALTER TABLE sessions DROP COLUMN context_base')
}
