/** IPC for a lesson's summary sheet, made only when he asks (study tools design §6). */
import { writeFile } from 'node:fs/promises'
import { join } from 'path'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import type { SessionsRepo } from '../db/sessions-repo'
import type { SheetMaker } from '../engine/sheet-maker'
import { displayTitle } from '../../core/lesson/lesson-name'
import { tMain } from '../language/i18n'

export function registerSheetHandlers(deps: { repo: SessionsRepo; sheets: SheetMaker }): void {
  const { repo, sheets } = deps
  const sessionIdOf = (p: unknown): string => {
    const id = (p as { sessionId?: unknown } | null)?.sessionId
    if (typeof id !== 'string' || !repo.getSession(id))
      throw new Error(tMain('main.app.sheet.no_such_lesson'))
    return id
  }
  ipcMain.handle('sheet:get', (_e, p) => repo.getSheet(sessionIdOf(p)))
  ipcMain.handle('sheet:make', (_e, p) => sheets.make(sessionIdOf(p)))
  ipcMain.handle('sheet:pdf', async (e, p) => {
    const id = sessionIdOf(p)
    if (!repo.getSheet(id)) throw new Error(tMain('main.app.sheet.make_first'))
    // The window prints only the open sheet (see the print styles in lesson.css).
    const pdf = await e.sender.printToPDF({ printBackground: false, pageSize: 'A4' })
    const owner = BrowserWindow.fromWebContents(e.sender)
    const name = tMain('main.app.sheet.pdf_name', {
      title: displayTitle(repo.getSession(id)!).replace(/[/\\:*?"<>|]/g, '-')
    })
    const opts = {
      defaultPath: join(app.getPath('documents'), name),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    }
    const r = owner ? await dialog.showSaveDialog(owner, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    await writeFile(r.filePath, pdf)
    return r.filePath
  })
}
