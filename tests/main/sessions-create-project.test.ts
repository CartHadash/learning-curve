/** Starting a project from the start box (v0.3.0): a lesson session with its project flag on. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  app: { getPath: () => '/tmp' }
}))

import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { registerIpcHandlers } from '../../src/main/lesson/lesson-ipc'
import type { Session } from '../../src/core/types'
import type { SessionView } from '../../src/shared/ipc'

let db: Db
let sessions: SessionsRepo

beforeEach(() => {
  handlers.clear()
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  registerIpcHandlers(
    sessions,
    ...([{}, {}, {}, {}, {}, '/uploads'] as unknown as [never, never, never, never, never, never])
  )
})

const create = (p: unknown): Promise<Session> =>
  handlers.get('sessions:create')!(null, p) as Promise<Session>
const flag = (id: string): unknown =>
  (db.prepare('SELECT is_project, kind FROM sessions WHERE id = ?').get(id) as Row).is_project
type Row = Record<string, unknown>

describe('sessions:create with project', () => {
  it('project:true stores is_project = 1 and keeps the kind a lesson', async () => {
    const s = await create({ goal: 'A small weather station', project: true })
    expect(flag(s.id)).toBe(1)
    expect(s).toMatchObject({ kind: 'lesson', isProject: true })
  })

  it('without it, the lesson is not a project', async () => {
    const s = await create({ goal: 'Why the sky is blue' })
    expect(flag(s.id)).toBe(0)
    expect(s.isProject).toBe(false)
  })

  it('practice ignores project', async () => {
    const s = await create({ goal: 'Vectors', kind: 'practice', project: true })
    expect(flag(s.id)).toBe(0)
    expect(s.kind).toBe('practice')
  })

  it('only a real true counts', async () => {
    const s = await create({ goal: 'Tides', project: 'yes' })
    expect(flag(s.id)).toBe(0)
  })

  it('sessions:get shows the project to the window, and sessions:list carries the flag', async () => {
    const p = await create({ goal: 'A small weather station', project: true })
    const l = await create({ goal: 'Tides' })
    const view = (await handlers.get('sessions:get')!(null, { id: p.id })) as SessionView
    expect(view.project).toEqual({ isProject: true, doneCard: null, scope: null, offer: 'none' })
    const lessonView = (await handlers.get('sessions:get')!(null, { id: l.id })) as SessionView
    expect(lessonView.project).toMatchObject({ isProject: false })
    const list = (await handlers.get('sessions:list')!(null, undefined)) as Session[]
    expect(list.find((s) => s.id === p.id)!.isProject).toBe(true)
    expect(list.find((s) => s.id === l.id)!.isProject).toBe(false)
  })

  it('the start box remembers Project as the mode last used', async () => {
    await create({ goal: 'A small weather station', project: true })
    expect(sessions.lessonDefaults().mode).toBe('project')
    await create({ goal: 'Tides' })
    expect(sessions.lessonDefaults().mode).toBe('teach')
    await create({ goal: 'Vectors', kind: 'practice', project: true })
    expect(sessions.lessonDefaults().mode).toBe('practice')
  })

  it('a practice has no project view', async () => {
    const s = await create({ goal: 'Vectors', kind: 'practice' })
    const view = (await handlers.get('sessions:get')!(null, { id: s.id })) as SessionView
    expect(view.project).toBeNull()
  })
})

describe('SessionsRepo project setters', () => {
  it('sets the flag, the card and the offer', () => {
    const s = sessions.createSession('Made-up goal', 'sonnet')
    sessions.setIsProject(s.id, true)
    sessions.setDoneCard(s.id, { title: 'T', points: ['a', 'b', 'c'], agreed: false, version: 1 })
    sessions.setProjectOffer(s.id, 'offered')
    expect(sessions.getSession(s.id)).toMatchObject({
      isProject: true,
      doneCard: { title: 'T', version: 1, agreed: false },
      projectOffer: 'offered'
    })
  })
})

describe('sessions:create picks the style for its mode (project roles 2026-12-21)', () => {
  const remembered: string[] = []
  const defaults = { lesson: 'guided|balanced', practice: 'coach|calm', project: 'role:mentor' }
  beforeEach(() => {
    handlers.clear()
    remembered.length = 0
    registerIpcHandlers(
      sessions,
      ...([{}, {}, {}, {}, {}, '/uploads'] as unknown as [
        never,
        never,
        never,
        never,
        never,
        never
      ]),
      undefined,
      undefined,
      undefined,
      undefined,
      (mode?: 'lesson' | 'practice' | 'project') => defaults[mode ?? 'lesson'],
      undefined,
      null,
      undefined,
      undefined,
      (id: string) => remembered.push(id)
    )
  })

  it('a project keeps its role and remembers it for the next project', async () => {
    const s = await create({ goal: 'A quiz app', project: true, persona: 'role:client' })
    expect(s.persona).toBe('role:client')
    expect(remembered).toEqual(['role:client'])
  })

  it('a project given a lesson voice starts in the project default, never a lesson shape', async () => {
    const s = await create({ goal: 'A quiz app', project: true, persona: 'socratic|detailed' })
    expect(s.persona).toBe('role:mentor')
  })

  it('a lesson given a project role starts in the lesson default', async () => {
    const s = await create({ goal: 'Tides', persona: 'role:client' })
    expect(s.persona).toBe('guided|balanced')
    expect(remembered).toEqual([])
  })
})
