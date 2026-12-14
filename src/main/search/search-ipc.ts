/** IPC for ⌘K search over lessons, ideas and Library files (study tools design §2). */
import { ipcMain } from 'electron'
import type { Db } from '../db/connection'
import { searchAll } from './search'

/** `db` is read at each search: the database the app has open now. */
export function registerSearchHandlers(db: () => Db): void {
  ipcMain.handle('search:all', (_e, p: { query?: unknown }) =>
    searchAll(db(), typeof p?.query === 'string' ? p.query.slice(0, 200) : '')
  )
}
