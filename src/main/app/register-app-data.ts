/**
 * The app's identity and Settings › Your data: where the data lives, its size, the privacy
 * folders, and Start fresh (everything moved to the Bin, then a clean restart).
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { app, ipcMain, shell } from 'electron'
import { claudeHome } from '../../core/app/privacy'
import { codexHome } from '../../core/ai/codex-config'
import type { ProcessRegistry } from '../processes/process-registry'
import type { TelegramIntake } from '../telegram/telegram-intake'
import type { LibraryIndexer } from '../library/indexer'
import type { BriefService } from '../brief/brief-service'
import { syncAgent } from '../brief/brief-runtime'
import { setUploadsFrozen } from '../lesson/uploads'
import type { AppIdentity } from './identity'
import { dataSize, eraseData } from './erase'
import { registerPrivacyHandlers } from './privacy-ipc'

export function registerAppData(deps: {
  identity: AppIdentity
  registry: ProcessRegistry
  telegram: TelegramIntake
  indexer: LibraryIndexer
  brief: BriefService
  baseDataDir: string
  /** Closes the database for good; the app must restart after it. */
  closeDb: () => void
}): void {
  const { identity, registry, telegram, indexer, brief: briefService } = deps
  ipcMain.handle('app:identity', () => ({ trial: identity.trial }))
  const dataDir = app.getPath('userData')
  ipcMain.handle('app:data-info', () => ({ dir: dataDir, bytes: dataSize(dataDir, existsSync) }))
  registerPrivacyHandlers({
    dataDir,
    claudeDir: claudeHome(process.env, homedir(), identity.claudeConfigDir),
    codexDir: codexHome(dataDir),
    home: homedir(),
    open: (p) => shell.openPath(p)
  })
  ipcMain.handle('app:start-fresh', async (_e, p: { confirm?: unknown }) => {
    const confirm = typeof p?.confirm === 'string' ? p.confirm : ''
    let closed = false
    try {
      const r = await eraseData(confirm, {
        dir: dataDir,
        exists: existsSync,
        stop: async () => {
          // Claude runs in its own process group: end it before its data goes to the Bin (its
          // record goes too, so no later sweep could find it), capped like quitting.
          await Promise.race([registry.stopAll(), new Promise((r) => setTimeout(r, 3500))])
          setUploadsFrozen(true)
          telegram.stop()
          indexer.stop()
        },
        removeAgent: async () => {
          briefService.set({ on: false })
          await syncAgent(briefService, deps.baseDataDir)
        },
        close: () => {
          deps.closeDb()
          closed = true
        },
        trash: (path) => shell.trashItem(path)
      })
      if (r.failed.length) console.error('[start fresh] could not move:', r.failed.join(', '))
    } finally {
      // Once the database is closed the app can't carry on: always restart.
      if (closed) {
        app.relaunch()
        app.exit(0)
      }
    }
  })
}
