/** IPC for the app's language (Russian version design 2026-12-03, §4). */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import { isLanguage } from '../../shared/i18n'
import type { LanguageState } from './language'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerLanguageHandlers(language: LanguageState): void {
  handle('settings:language', () => language.get())
  handle('settings:set-language', (p) => {
    if (!isLanguage(p?.language)) throw new Error('Choose English or Русский.')
    return language.set(p.language)
  })
}
