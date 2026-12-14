/** IPC for tutor personas (tutor personas design 2026-12-03): the list, the default, the folder. */
import { ipcMain, shell } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { PersonaLibrary } from '../engine/personas'
import { tMain } from '../language/i18n'
import { isPracticeStyle } from '../../core/personas/persona'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerPersonaHandlers(deps: { personas: PersonaLibrary; dir: string }): void {
  const { personas } = deps
  handle('personas:list', () => personas.all())
  handle('personas:set-default', (p) => {
    if (typeof p?.id !== 'string') throw new Error(tMain('main.app.personas.missing'))
    personas.setDefault(p.id)
    return isPracticeStyle(p.id) ? personas.practiceDefaultId() : personas.defaultId()
  })
  handle('personas:open-folder', async () => {
    personas.ensureFolder()
    const problem = await shell.openPath(deps.dir)
    if (problem) throw new Error(tMain('main.app.personas.folder_failed'))
  })
}
