/** IPC for the daily brief's settings and "Send it now". */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { BriefService } from './brief-service'
import { tMain } from '../language/i18n'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerBriefHandlers(deps: {
  brief: BriefService
  telegramLinked: () => boolean
  /** Installs or removes the LaunchAgent to match the settings. */
  syncAgent: () => Promise<void>
}): void {
  const { brief } = deps
  const view = (): Res<'brief:get'> => ({
    ...brief.settings(),
    telegramLinked: deps.telegramLinked()
  })
  handle('brief:get', view)
  handle('brief:set', async (p) => {
    const before = brief.settings()
    brief.set({
      on: typeof p?.on === 'boolean' ? p.on : undefined,
      time: typeof p?.time === 'string' ? p.time : undefined,
      mac: typeof p?.mac === 'boolean' ? p.mac : undefined,
      telegram: typeof p?.telegram === 'boolean' ? p.telegram : undefined
    })
    const after = brief.settings()
    if (before.on !== after.on || before.time !== after.time) {
      try {
        await deps.syncAgent()
      } catch (e) {
        // Put things back as they were, and make sure no half-installed job is left behind.
        brief.set({ on: before.on, time: before.time })
        await deps.syncAgent().catch(() => undefined)
        throw new Error(
          tMain('main.brief.ipc.schedule_refused', {
            error: e instanceof Error ? e.message : String(e)
          }),
          { cause: e }
        )
      }
    }
    return view()
  })
  handle('brief:send-now', () => brief.send({ force: true }))
}
