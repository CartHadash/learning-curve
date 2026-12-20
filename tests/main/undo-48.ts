import type { Db } from '../../src/main/db/connection'
import { undo49 } from './undo-49'

/** Undoes version 48 (a check's re-mark by the tutor) and 49, for tests that rebuild an older database. */
export function undo48(db: Db): void {
  undo49(db)
  db.exec('ALTER TABLE checks DROP COLUMN regrade')
}
