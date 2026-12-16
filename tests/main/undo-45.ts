import type { Db } from '../../src/main/db/connection'
import { undo46 } from './undo-46'

/** Undoes version 45 (how each page of a picture-heavy file was read) and 46, for tests that rebuild an older database. */
export function undo45(db: Db): void {
  undo46(db)
  db.exec('DROP TABLE page_reads')
}
