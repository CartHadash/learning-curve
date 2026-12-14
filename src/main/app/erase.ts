import { lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
/**
 * Start fresh: stops what is running, removes the daily brief's job, and moves the app's data to
 * the Bin (recoverable from there). The caller then restarts the app, which begins empty.
 */
import { confirmsStartFresh, dataItems, START_FRESH_PHRASES } from '../../core/app/data-items'
import { mainLocale, tMain } from '../language/i18n'

export async function eraseData(
  confirm: string,
  deps: {
    dir: string
    exists: (path: string) => boolean
    /** Stops watchers, polling, timers and any running Claude (awaited before the database closes). */
    stop: () => void | Promise<void>
    /** Closes the database, once nothing else needs it. */
    close: () => void
    trash: (path: string) => Promise<void>
    removeAgent: () => Promise<void>
  }
): Promise<{ moved: number; failed: string[] }> {
  if (!confirmsStartFresh(confirm)) {
    // Names the phrase of the language he is in (either phrase still confirms).
    const phrase = START_FRESH_PHRASES[mainLocale() === 'ru' ? 'ru' : 'en']
    throw new Error(tMain('main.app.erase.type_to_confirm', { phrase }))
  }
  await deps.stop()
  await deps.removeAgent().catch(() => undefined)
  deps.close()
  // Once the database is closed there is no going back: move everything that can be moved.
  const failed: string[] = []
  let moved = 0
  for (const item of dataItems(deps.dir, deps.exists)) {
    try {
      await deps.trash(item)
      moved++
    } catch {
      failed.push(item)
    }
  }
  return { moved, failed }
}

/** How much of the folder is his data (the items Start fresh would move). */
export function dataSize(dir: string, exists: (path: string) => boolean): number {
  const size = (p: string): number => {
    const st = lstatSync(p) // links are not followed
    if (st.isSymbolicLink()) return 0
    if (!st.isDirectory()) return st.size
    return readdirSync(p).reduce((n, name) => n + size(join(p, name)), 0)
  }
  return dataItems(dir, exists).reduce((n: number, p) => {
    try {
      return n + size(p)
    } catch {
      return n
    }
  }, 0)
}
