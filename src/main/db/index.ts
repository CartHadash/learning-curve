import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDatabase, type Db } from './connection'
import { migrate } from './migrations'

/** Opens (creating if needed) Learning Curve's database in the app's data folder and migrates it. */
export function initDatabase(userDataDir: string): Db {
  mkdirSync(userDataDir, { recursive: true })
  const db = openDatabase(join(userDataDir, 'learning-curve.db'))
  migrate(db)
  return db
}
