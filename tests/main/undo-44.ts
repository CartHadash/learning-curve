import type { Db } from '../../src/main/db/connection'
import { undo45 } from './undo-45'

/** Undoes version 44 (paper scope, his own marks, readings and their corrections) and 45, for tests that rebuild an older database. */
export function undo44(db: Db): void {
  undo45(db)
  db.exec('ALTER TABLE papers DROP COLUMN scope')
  db.exec('ALTER TABLE paper_attempts DROP COLUMN self_marks')
  db.exec('ALTER TABLE paper_attempts DROP COLUMN reading')
  db.exec('DROP TABLE reading_corrections')
}
