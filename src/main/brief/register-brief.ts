/**
 * The daily brief in the open app: its handlers, the launchd schedule kept pointing at this app,
 * and a check each minute that sends it when due (launchd's hidden run sends it when closed).
 */
import { clearStaleAgents, syncAgent } from './brief-runtime'
import type { BriefService } from './brief-service'
import { registerBriefHandlers } from './brief-ipc'

export function registerBrief(deps: {
  brief: BriefService
  telegramLinked: () => boolean
  baseDataDir: string
}): void {
  const { brief: briefService, baseDataDir } = deps
  registerBriefHandlers({
    brief: briefService,
    telegramLinked: deps.telegramLinked,
    syncAgent: () => syncAgent(briefService, baseDataDir)
  })
  // Keep the schedule pointing at this app (it moves to /Applications in slice 11).
  // Old-label jobs go first, so the job under the new label is installed after them.
  void clearStaleAgents()
    .then(() => (briefService.settings().on ? syncAgent(briefService, baseDataDir) : undefined))
    .catch(() => undefined)
  setInterval(() => {
    if (briefService.due()) void briefService.send()
  }, 60_000)
}
