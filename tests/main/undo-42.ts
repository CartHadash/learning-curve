import type { Db } from '../../src/main/db/connection'
import { undo43 } from './undo-43'

/** Undoes version 42 (sections of notes, slides and photos) and 43, for tests that rebuild an older database. */
export function undo42(db: Db): void {
  undo43(db)
  db.exec('DROP TABLE file_sections')
}
