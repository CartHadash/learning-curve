/**
 * The setup steps and feature counters the app records (first-run setup design §7): counted
 * where each feature already runs, and setup's steps from the first run only.
 */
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
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { UsageRepo } from '../../src/main/db/usage-repo'
import { registerIpcHandlers } from '../../src/main/lesson/lesson-ipc'
import { rerunIds, setupService } from '../../src/main/setup/setup-ipc'
import { usageRecorder } from '../../src/main/usage/usage-ipc'
import { emptyProfile } from '../../src/core/profile/profile'

let db: Db
let sessions: SessionsRepo
let usage: UsageRepo

beforeEach(() => {
  handlers.clear()
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  usage = new UsageRepo(db)
})

const total = (name: string): number => usage.counters().find((c) => c.name === name)?.count ?? 0

describe('feature counters', () => {
  it('starting a lesson counts it', async () => {
    const record = usageRecorder(usage)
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
      undefined,
      record.count
    )
    const create = handlers.get('sessions:create')!
    await create(null, { goal: 'Why the sky is blue' })
    await create(null, { goal: 'Again', kind: 'practice' })
    await create(null, { goal: 'And again' })
    expect(total('lesson-started')).toBe(2)
    expect(total('practice-started')).toBe(1)
    // Numbers only: the goal he typed is nowhere in the usage tables.
    expect(JSON.stringify(usage.counters())).not.toContain('sky')
  })

  it('a counter that fails to save never stops the lesson', async () => {
    const record = usageRecorder({
      ...usage,
      count: () => {
        throw new Error('disk full')
      },
      event: () => undefined,
      events: () => []
    } as unknown as UsageRepo)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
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
      undefined,
      record.count
    )
    const s = await handlers.get('sessions:create')!(null, { goal: 'Tides' })
    expect((s as { title: string }).title).toBeTruthy()
  })
})

describe('setup steps', () => {
  const runner = {
    start: vi.fn(async () => undefined),
    isRunning: () => false,
    stopAndWait: async () => undefined,
    retry: vi.fn(async () => undefined)
  }
  const service = (): ReturnType<typeof setupService> =>
    setupService({
      profile: new ProfileRepo(db),
      sessions,
      runner,
      addFile: async () => 1,
      language: () => 'en',
      apply: () => undefined,
      signInAddress: () => undefined,
      openExternal: () => undefined,
      usage: usageRecorder(usage)
    })
  const names = (): string[] => usage.events().map((e) => e.name)

  it('records the welcome page once, then the conversation and its end', async () => {
    const svc = service()
    svc.status()
    svc.status()
    const s = await svc.begin()
    svc.onUpdate({ sessionId: s.id, kind: 'setup-done', data: null })
    svc.onUpdate({ sessionId: s.id, kind: 'setup-done', data: null })
    expect(names()).toEqual(['welcome-shown', 'conversation-started', 'setup-done'])
  })

  it('a correction after the card is never recorded as a finish', async () => {
    const svc = service()
    const s = await svc.begin()
    svc.onUpdate({ sessionId: s.id, kind: 'setup-done', data: { correction: true } })
    expect(names()).toEqual(['conversation-started'])
  })

  it('records a skip, and nothing for an install that never sees setup', async () => {
    const svc = service()
    svc.status()
    await svc.skip()
    expect(names()).toEqual(['welcome-shown', 'setup-skipped'])
    usage = new UsageRepo((db = openDatabase(':memory:')))
    migrate(db)
    sessions = new SessionsRepo(db)
    new ProfileRepo(db).save(emptyProfile(), 'existing')
    service().status()
    expect(names()).toEqual([])
  })

  it('a rerun of setup records nothing, so the first setup keeps its minutes', async () => {
    new ProfileRepo(db).save(emptyProfile(), 'setup')
    const svc = service()
    const s = await svc.rerun()
    svc.onUpdate({ sessionId: s.id, kind: 'setup-done', data: null })
    await svc.skip()
    expect(rerunIds.has(s.id)).toBe(true)
    expect(names()).toEqual([])
  })
})
