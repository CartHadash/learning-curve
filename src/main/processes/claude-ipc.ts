/** IPC for the sidebar's "Claude is working" list, its Stop buttons and the launch notice. */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import { leftoverNotice, type Job } from '../../core/processes/claude-processes'
import type { ProcessRegistry } from './process-registry'
import { mainLocale, tMain } from '../language/i18n'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerClaudeHandlers(deps: {
  registry: ProcessRegistry
  /** A lesson's own Stop: it aborts the turn, rolls it back, then the registry ends the group. */
  stopLesson: (sessionId: string) => void
  /** The jobs the launch sweep stopped. */
  swept: Promise<Job[]>
  /** Whether to tell him about them: only while Claude on his login teaches. */
  notice: () => boolean
}): void {
  const { registry } = deps
  let noticeGiven = false
  handle('claude:jobs', () => registry.list())
  handle('claude:stop', async (p) => {
    const id = typeof p?.id === 'string' ? p.id : ''
    const run = registry.list().find((j) => j.id === id)
    if (!run) return
    if (run.job.kind === 'lesson' && run.job.sessionId) deps.stopLesson(run.job.sessionId)
    await registry.stop(id)
  })
  handle('claude:leftovers', async () => {
    const jobs = await deps.swept
    if (noticeGiven || !deps.notice()) return null
    noticeGiven = true
    return leftoverNotice(jobs, tMain, mainLocale())
  })
}
