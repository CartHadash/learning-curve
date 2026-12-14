/**
 * The mistake log's requests (2026-12-14): his marks on tutor replies, and the list in Settings.
 * Everything stays in his database; nothing here sends anything anywhere.
 */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { SlipsRepo } from '../db/slips-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import { replyExcerpt, SLIP_TEXT_MAX } from '../../core/slips/slips'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const idOf = (p: unknown, key: string): string => {
  const v = isObject(p) ? p[key] : undefined
  if (typeof v !== 'string' || !v || v.length > 100) throw new Error(`A ${key} is needed.`)
  return v
}

const noteOf = (p: unknown): string | undefined => {
  const v = isObject(p) ? p.note : undefined
  if (v === undefined) return undefined
  if (typeof v !== 'string' || v.length > SLIP_TEXT_MAX * 4) throw new Error('A short note only.')
  return v
}

export function registerSlipsHandlers(deps: {
  slips: SlipsRepo
  sessions: Pick<SessionsRepo, 'getSession'>
  /** The AI provider in use now (his choice in Settings). */
  provider: () => string | null
}): void {
  const { slips } = deps

  handle('slips:list', () => slips.list())

  handle('slips:delete', (p) => {
    const id = isObject(p) ? p.id : undefined
    if (!Number.isInteger(id)) throw new Error('A slip id is needed.')
    slips.delete(id as number)
  })

  handle('slips:flagged', (p) => slips.flagged(idOf(p, 'sessionId')))

  handle('slips:flag', (p) => {
    const messageId = idOf(p, 'messageId')
    const note = noteOf(p)
    const marked = slips.byMessage(messageId)
    if (marked) return note === undefined ? marked : slips.setNote(marked.id, note)!
    const message = slips.message(messageId)
    if (!message || message.role !== 'teacher') throw new Error('Only a tutor reply can be marked.')
    const session = deps.sessions.getSession(message.sessionId)
    return slips.add({
      source: 'learner',
      kind: 'wrong',
      what: note ?? '',
      fix: null,
      sessionId: message.sessionId,
      stepId: session?.currentNodeId ?? null,
      model: session?.model ?? null,
      provider: deps.provider(),
      replyExcerpt: replyExcerpt(message.markdown, 'start'),
      messageId
    })
  })

  handle('slips:unflag', (p) => slips.unflag(idOf(p, 'messageId')))
}
