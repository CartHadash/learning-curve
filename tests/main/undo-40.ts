import type { Db } from '../../src/main/db/connection'
import { undo42 } from './undo-42'

/** Undoes version 40 (the question history import) and 42, for tests that rebuild an older database. */
export function undo40(db: Db): void {
  undo42(db)
  db.exec('DROP TABLE history_imports')
}
