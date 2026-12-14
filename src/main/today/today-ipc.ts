/**
 * IPC for the Today panel and the Toddle calendar link. The link is private (anyone with it can
 * read his deadlines), so it is stored encrypted and never sent back to the window.
 */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { TodayService } from './today-service'
import { parseIcal } from '../../core/today/ical'
import { tMain } from '../language/i18n'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

/** Today on his Mac, as YYYY-MM-DD. */
export const localToday = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** webcal:// links are https:// underneath. */
export const toFetchUrl = (url: string): string => url.trim().replace(/^webcal:\/\//i, 'https://')

export async function fetchCalendar(url: string): Promise<string> {
  const r = await fetch(toFetchUrl(url), { signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new Error(tMain('main.brief.today.toddle_status', { status: r.status }))
  return r.text()
}

export function registerTodayHandlers(deps: {
  today: TodayService
  saveToddleUrl: (url: string) => void
  clearToddleUrl: () => void
  emit: () => void
}): void {
  const { today } = deps
  handle('today:get', () => today.get(localToday()))
  const changed = (): ReturnType<TodayService['deadlines']> => {
    deps.emit()
    return today.deadlines(localToday())
  }
  const fields = (
    p: { title?: unknown; due?: unknown; subjectId?: unknown } | undefined
  ): { title: string; due: string; subjectId: string | null } => ({
    title: typeof p?.title === 'string' ? p.title : '',
    due: typeof p?.due === 'string' ? p.due : '',
    subjectId: typeof p?.subjectId === 'string' ? p.subjectId : null
  })
  const id = (p: { id?: unknown } | undefined): number => {
    if (typeof p?.id !== 'number' || !Number.isInteger(p.id))
      throw new Error(tMain('main.brief.today.unknown_deadline'))
    return p.id
  }
  handle('deadlines:list', () => today.deadlines(localToday()))
  handle('deadlines:add', (p) => {
    today.addDeadline(fields(p), localToday())
    return changed()
  })
  handle('deadlines:update', (p) => {
    today.updateDeadline(id(p), fields(p), localToday())
    return changed()
  })
  handle('deadlines:remove', (p) => {
    today.removeDeadline(id(p))
    return changed()
  })
  handle('deadlines:hide', (p) => {
    if (typeof p?.uid !== 'string' || !p.uid)
      throw new Error(tMain('main.brief.today.unknown_deadline'))
    today.hideToddle(p.uid)
    return changed()
  })
  handle('deadlines:unhide', (p) => {
    if (typeof p?.uid !== 'string' || !p.uid)
      throw new Error(tMain('main.brief.today.unknown_deadline'))
    today.unhideToddle(p.uid)
    return changed()
  })
  handle('deadlines:set-subject', (p) => {
    if (typeof p?.key !== 'string' || !p.key)
      throw new Error(tMain('main.brief.today.unknown_deadline'))
    const subjectId = typeof p.subjectId === 'string' && p.subjectId ? p.subjectId : null
    today.setDeadlineSubject(p.key, subjectId)
    return changed()
  })
  handle('today:set', (p) => {
    today.set({ examDate: typeof p?.examDate === 'string' ? p.examDate : undefined })
    return today.get(localToday())
  })
  handle('toddle:connect', async (p) => {
    const url = typeof p?.url === 'string' ? p.url.trim() : ''
    if (!/^(https|webcal):\/\/\S+$/i.test(url))
      throw new Error(tMain('main.brief.today.paste_link'))
    let text: string
    try {
      text = await fetchCalendar(url)
    } catch (e) {
      throw new Error(
        tMain('main.brief.today.cant_open', {
          error: (e instanceof Error ? e.message : String(e)).split(url).join('[link]')
        }),
        { cause: e }
      )
    }
    try {
      parseIcal(text)
    } catch (e) {
      throw new Error(tMain('main.brief.today.not_calendar'), { cause: e })
    }
    deps.saveToddleUrl(url)
    await today.refreshToddle(fetchCalendar)
    deps.emit()
    return today.get(localToday())
  })
  handle('toddle:disconnect', () => {
    deps.clearToddleUrl()
    today.forgetToddle()
    deps.emit()
    return today.get(localToday())
  })
  handle('toddle:refresh', async () => {
    await today.refreshToddle(fetchCalendar)
    return today.get(localToday())
  })
}
