import type { Db } from '../../src/main/db/connection'
import { undo44 } from './undo-44'

/** Undoes version 43 (own start and the style tip on sessions) and 44, for tests that rebuild an older database. */
export function undo43(db: Db): void {
  undo44(db)
  db.exec('ALTER TABLE sessions DROP COLUMN own_start')
  db.exec('ALTER TABLE sessions DROP COLUMN style_tip')
}
