/**
 * IPC for the Inbox screen: the items (photos and PDFs from his Telegram bot) and what he does
 * with each one.
 */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { InboxRepo, InboxStatus } from '../db/inbox-repo'
import type { PapersRepo } from '../db/papers-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import { toPaper } from './actions'
import { tMain } from '../language/i18n'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

const id = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isInteger(v))
    throw new Error(tMain('main.app.inbox.choose_item'))
  return v
}

export function registerInboxHandlers(deps: {
  inbox: InboxRepo
  papers: PapersRepo
  sessions: SessionsRepo
  emit: () => void
}): void {
  const { inbox, papers, sessions } = deps

  handle('inbox:list', () => {
    return {
      items: inbox.list('all'),
      newCount: inbox.countNew(),
      pending: sessions
        .listActiveSessions()
        .filter((s) => s.kind !== 'practice' && sessions.pendingCheck(s.id))
        .map((s) => ({ sessionId: s.id, title: s.title })),
      papers: papers
        .listPapers()
        .filter((p) => p.status === 'ready')
        .map((p) => ({
          id: p.id,
          title: p.title,
          questions: papers.paperQuestions(p.id).map((q) => ({ id: q.id, position: q.position }))
        }))
    }
  })

  handle('inbox:status', (p) => {
    const status = p?.status as InboxStatus
    if (!['new', 'filed', 'dismissed'].includes(status))
      throw new Error(tMain('main.app.inbox.unknown_status'))
    inbox.setStatus(id(p.id), status)
    deps.emit()
  })

  handle('inbox:subject', (p) => {
    inbox.setSubject(id(p?.id), typeof p.subjectId === 'string' && p.subjectId ? p.subjectId : null)
  })

  handle('inbox:to-paper', (p) => {
    if (typeof p?.paperId !== 'string' || !Array.isArray(p.assign))
      throw new Error(tMain('main.app.inbox.choose_paper_and_questions'))
    const assign = p.assign.filter(
      (a): a is { upload: string; questionId: string } =>
        typeof a?.upload === 'string' && typeof a?.questionId === 'string'
    )
    const r = toPaper({ papers, inbox }, id(p.id), p.paperId, assign)
    deps.emit()
    return r
  })

  handle('inbox:use', (p) => {
    const item = inbox.get(id(p?.id))
    if (!item) throw new Error(tMain('main.app.inbox.item_gone'))
    inbox.setStatus(item.id, 'used')
    deps.emit()
    return item
  })
}
