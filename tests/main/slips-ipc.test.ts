import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { registerSlipsHandlers } from '../../src/main/lesson/slips-ipc'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { SlipsRepo } from '../../src/main/db/slips-repo'
import type { SlipRow } from '../../src/core/slips/slips'

// Made-up data only.
const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)
let sessions: SessionsRepo
let slips: SlipsRepo

beforeEach(() => {
  handlers.clear()
  const db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  slips = new SlipsRepo(db)
  registerSlipsHandlers({ slips, sessions, provider: () => 'claude-sub' })
})

describe('slips IPC', () => {
  it('marks a tutor reply, sets its note, lists, unmarks and deletes', async () => {
    const s = sessions.createSession('Made-up lesson', 'sonnet')
    const m = sessions.appendMessage(s.id, 'teacher', 'The derivative of x² is x.')
    const r = (await call('slips:flag', { messageId: m.id })) as SlipRow
    expect(r).toMatchObject({
      source: 'learner',
      kind: 'wrong',
      what: '',
      sessionId: s.id,
      model: 'sonnet',
      provider: 'claude-sub',
      replyExcerpt: 'The derivative of x² is x.',
      messageId: m.id
    })
    expect(await call('slips:flagged', { sessionId: s.id })).toEqual([m.id])
    // A second press with a note keeps one mark and sets its note.
    const noted = (await call('slips:flag', { messageId: m.id, note: 'It is 2x' })) as SlipRow
    expect(noted.id).toBe(r.id)
    expect(noted.what).toBe('It is 2x')
    expect(await call('slips:list')).toHaveLength(1)
    await call('slips:unflag', { messageId: m.id })
    expect(await call('slips:flagged', { sessionId: s.id })).toEqual([])
    const again = (await call('slips:flag', { messageId: m.id })) as SlipRow
    await call('slips:delete', { id: again.id })
    expect(await call('slips:list')).toEqual([])
  })
  it('refuses his own messages, unknown ids and bad input', async () => {
    const s = sessions.createSession('Made-up lesson', 'sonnet')
    const mine = sessions.appendMessage(s.id, 'learner', 'Hi')
    await expect(call('slips:flag', { messageId: mine.id })).rejects.toThrow()
    await expect(call('slips:flag', { messageId: 'nope' })).rejects.toThrow()
    await expect(call('slips:flag', {})).rejects.toThrow()
    await expect(call('slips:flag', { messageId: mine.id, note: 5 })).rejects.toThrow()
    await expect(call('slips:delete', { id: 'x' })).rejects.toThrow()
    await expect(call('slips:flagged', null)).rejects.toThrow()
  })
})
