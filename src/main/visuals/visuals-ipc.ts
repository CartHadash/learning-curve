/** The lesson window's one request about visuals: try again to build one that failed. */
import { ipcMain } from 'electron'
import type { DemoBuilder } from '../engine/demo-builder'

export function registerVisualHandlers(demos: Pick<DemoBuilder, 'retry'>): void {
  ipcMain.handle('demo:retry', (_event, p: unknown) => {
    const id = (p as { id?: unknown } | null)?.id
    // The card hears how it goes through the lesson's updates, so nothing waits for the build.
    if (typeof id === 'string') void demos.retry(id)
  })
}
