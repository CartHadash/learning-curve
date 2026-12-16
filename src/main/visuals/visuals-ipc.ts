/**
 * The lesson window's requests about visuals: try again to build one that failed, and keep what
 * he did inside one for the tutor (checked again here: the page that sent it was written by an AI).
 */
import { ipcMain } from 'electron'
import type { DemoBuilder } from '../engine/demo-builder'
import type { SessionsRepo } from '../db/sessions-repo'
import { readActivity, readStored, withRun } from '../../core/engine/visual-activity'

type ActivityRepo = Pick<SessionsRepo, 'getDemo' | 'getDemoAnswers' | 'setDemoAnswers'>

/** Keeps one run's summary with its visual. False when the message or the visual isn't good. */
export function keepActivity(repo: ActivityRepo, p: unknown, now = Date.now()): boolean {
  const o = p as { id?: unknown; message?: unknown } | null
  if (typeof o?.id !== 'string') return false
  const read = readActivity(o.message)
  if (!read) return false
  const demo = repo.getDemo(o.id)
  if (!demo || demo.status !== 'done') return false
  const stored = withRun(readStored(repo.getDemoAnswers(o.id)), read.run, read.activity, now)
  repo.setDemoAnswers(o.id, JSON.stringify(stored))
  return true
}

export function registerVisualHandlers(
  demos: Pick<DemoBuilder, 'retry'>,
  repo: ActivityRepo
): void {
  ipcMain.handle('demo:retry', (_event, p: unknown) => {
    const id = (p as { id?: unknown } | null)?.id
    // The card hears how it goes through the lesson's updates, so nothing waits for the build.
    if (typeof id === 'string') void demos.retry(id)
  })
  ipcMain.handle('demo:activity', (_event, p: unknown) => keepActivity(repo, p))
}
