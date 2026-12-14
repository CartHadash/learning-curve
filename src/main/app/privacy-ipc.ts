/** IPC for Settings › Guide › Your data and privacy: the folders it names, and Show in Finder. */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import { tildePath } from '../../core/app/privacy'
import { tMain } from '../language/i18n'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerPrivacyHandlers(d: {
  dataDir: string
  claudeDir: string
  codexDir: string
  home: string
  /** shell.openPath: '' on success, else the error. */
  open: (path: string) => Promise<string>
}): void {
  handle('app:privacy-info', () => ({
    dataDir: tildePath(d.dataDir, d.home),
    claudeDir: tildePath(d.claudeDir, d.home),
    codexDir: tildePath(d.codexDir, d.home)
  }))
  handle('app:show-data', async () => {
    const error = await d.open(d.dataDir)
    if (error) throw new Error(tMain('main.app.data.show_failed'))
  })
}
