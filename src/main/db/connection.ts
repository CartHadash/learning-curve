import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

/**
 * Opens the SQLite database at `path` (or ':memory:' for tests) using Node's built-in sqlite.
 * WAL mode lets reads continue while a write is in progress; foreign keys are enforced.
 */
export function openDatabase(path: string): Db {
  const db = new DatabaseSync(path)
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  // The open app and the hidden brief run can share the file: wait for a lock rather than fail.
  db.exec('PRAGMA busy_timeout = 5000')
  return db
}

let savepoints = 0

/**
 * Runs `fn` as one unit: all of its writes are kept, or none are. Built on SQLite savepoints, so
 * it can wrap code that opens a unit of its own (confirming a marking also records the attempt).
 */
export function transaction<T>(db: Db, fn: () => T): T {
  const name = `sp${++savepoints}`
  db.exec(`SAVEPOINT ${name}`)
  try {
    const result = fn()
    db.exec(`RELEASE ${name}`)
    return result
  } catch (e) {
    db.exec(`ROLLBACK TO ${name}`)
    db.exec(`RELEASE ${name}`)
    throw e
  }
}
