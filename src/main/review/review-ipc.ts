/** IPC for reviews of fading ideas (final-version design §8). */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { ReviewService } from './review-service'
import { localToday } from '../today/today-ipc'
import type { FeatureName } from '../../core/usage/events'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerReviewHandlers(deps: {
  service: ReviewService
  emit: () => void
  /** Counts a feature for the usage report (never throws). */
  count?: (feature: FeatureName) => void
}): void {
  handle('review:status', () => deps.service.status(localToday()))
  handle('review:start', (p) => {
    const ids = Array.isArray(p?.ids)
      ? p.ids.filter((x): x is number => Number.isInteger(x))
      : undefined
    const s = deps.service.start(ids, localToday())
    deps.count?.('review-started')
    deps.emit()
    return s
  })
}
