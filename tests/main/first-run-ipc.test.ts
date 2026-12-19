import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { registerFirstRunHandlers } from '../../src/main/setup/first-run-ipc'
import { emptyProfile, type ProgrammeKind } from '../../src/core/profile/profile'

const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)

let repo: ProfileRepo
let store: Map<string, string>
let changed: ReturnType<typeof vi.fn<() => void>>

const saveKind = (kind: ProgrammeKind): void => {
  const p = emptyProfile()
  p.programmeKind = kind
  repo.save(p, 'setup')
}

beforeEach(() => {
  handlers.clear()
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new ProfileRepo(db)
  store = new Map()
  changed = vi.fn<() => void>()
  registerFirstRunHandlers({
    changed,
    profile: repo,
    settings: {
      get: (k) => store.get(k) ?? null,
      set: (k, v) => void (v === null ? store.delete(k) : store.set(k, v))
    }
  })
})

describe('first-run IPC', () => {
  it('runs the tour and hides both tabs for a self-study learner who has chosen nothing', async () => {
    saveKind('self-study')
    expect(await call('firstrun:get')).toEqual({
      tour: true,
      deadlines: false,
      papers: false,
      boundaries: false,
      resume: true,
      corner: true,
      time: true
    })
  })

  it('hides a start-screen part once switched off, and shows it again once switched on', async () => {
    saveKind('ib')
    expect(await call('firstrun:set-tab', { tab: 'corner', on: false })).toMatchObject({
      resume: true,
      corner: false
    })
    expect(store.get('show_corner')).toBe('0')
    // Study time is on until switched off, and back on again.
    expect(await call('firstrun:get')).toMatchObject({ time: true })
    expect(await call('firstrun:set-tab', { tab: 'time', on: false })).toMatchObject({
      time: false
    })
    expect(store.get('show_time')).toBe('0')
    expect(await call('firstrun:set-tab', { tab: 'time', on: true })).toMatchObject({ time: true })
    await call('firstrun:set-tab', { tab: 'corner', on: true })
    expect(await call('firstrun:get')).toMatchObject({ corner: true })
  })

  it('tells the windows once a switch is saved, and not for a read or a refused change', async () => {
    saveKind('ib')
    await call('firstrun:get')
    expect(changed).not.toHaveBeenCalled()
    await expect(call('firstrun:set-tab', { tab: 'nope', on: true })).rejects.toThrow()
    expect(changed).not.toHaveBeenCalled()
    await call('firstrun:set-tab', { tab: 'papers', on: false })
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('remembers that the tour is done', async () => {
    saveKind('self-study')
    await call('firstrun:tour-done')
    expect(store.get('tour_done')).toBe('1')
    expect(await call('firstrun:get')).toMatchObject({ tour: false })
  })

  it('stores each tab on its own and keeps the choice when the profile changes', async () => {
    saveKind('self-study')
    expect(await call('firstrun:set-tab', { tab: 'papers', on: true })).toMatchObject({
      deadlines: false,
      papers: true
    })
    expect(store.get('show_papers')).toBe('1')
    await call('firstrun:set-tab', { tab: 'deadlines', on: true })
    await call('firstrun:set-tab', { tab: 'papers', on: false })
    expect(store.get('show_papers')).toBe('0')
    saveKind('ib')
    expect(await call('firstrun:get')).toMatchObject({ deadlines: true, papers: false })
  })

  it('reads the old combined choice for both tabs until one is chosen', async () => {
    saveKind('ib')
    store.set('exam_tools', '0')
    expect(await call('firstrun:get')).toMatchObject({ deadlines: false, papers: false })
    await call('firstrun:set-tab', { tab: 'papers', on: true })
    expect(await call('firstrun:get')).toMatchObject({ deadlines: false, papers: true })
  })

  it('rejects a non-boolean choice or an unknown tab', async () => {
    saveKind('ib')
    await expect(async () =>
      call('firstrun:set-tab', { tab: 'papers', on: 'yes' })
    ).rejects.toThrow()
    await expect(async () => call('firstrun:set-tab', { tab: 'graph', on: true })).rejects.toThrow()
  })
})
