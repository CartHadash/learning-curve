/**
 * IPC for tutor personas (tutor personas design 2026-12-03): the list, the default, the folder.
 * His own visual skills (visual skills Build B) work the same way: a list and a folder.
 */
import { ipcMain, shell } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { PersonaLibrary } from '../engine/personas'
import { tMain } from '../language/i18n'
import { isPracticeStyle } from '../../core/personas/persona'
import { ensureVisualSkillsFolder, visualSkillEntries } from '../engine/visual-skills'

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

export function registerVisualSkillHandlers(deps: { dir: string }): void {
  handle('visual-skills:list', () => visualSkillEntries(tMain))
  handle('visual-skills:open-folder', async () => {
    ensureVisualSkillsFolder(deps.dir)
    const problem = await shell.openPath(deps.dir)
    if (problem) throw new Error(tMain('main.app.visual_skills.folder_failed'))
  })
}
