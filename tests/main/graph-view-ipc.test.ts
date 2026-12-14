import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { registerGraphViewHandlers } from '../../src/main/graph/graph-view-ipc'
import { DEFAULT_VIEW } from '../../src/core/graph/view-settings'

const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)
let store: Map<string, string>

beforeEach(() => {
  handlers.clear()
  store = new Map()
  registerGraphViewHandlers({
    settings: {
      get: (k) => store.get(k) ?? null,
      set: (k, v) => void (v === null ? store.delete(k) : store.set(k, v))
    }
  })
})

describe('graph view IPC', () => {
  it('gives the defaults on an empty store', async () => {
    expect(await call('graph:view-get')).toEqual(DEFAULT_VIEW)
  })

  it('snaps, stores and returns a change', async () => {
    const res = await call('graph:view-set', { labelSize: 1.25 })
    expect(JSON.parse(store.get('graph_view')!).labelSize).toBe(1.2)
    expect(res).toMatchObject({ labelSize: 1.2 })
    expect(await call('graph:view-get')).toMatchObject({ labelSize: 1.2 })
    expect(await call('graph:view-set', {})).toMatchObject({ labelSize: 1.2 })
  })

  it('resets when sent the defaults', async () => {
    await call('graph:view-set', { spacing: 2, regions: false, groupBy: 'lesson' })
    await call('graph:view-set', DEFAULT_VIEW)
    expect(await call('graph:view-get')).toEqual(DEFAULT_VIEW)
  })
})

describe('graph pins IPC', () => {
  it('starts empty and round-trips a pin', async () => {
    expect(await call('graph:pins-get')).toEqual({})
    await call('graph:pins-set', { id: 7, x: 10.5, y: -3 })
    await call('graph:pins-set', { id: 8, x: 1, y: 2 })
    await call('graph:pins-set', { id: 7, x: 11, y: 0 })
    expect(await call('graph:pins-get')).toEqual({ '7': { x: 11, y: 0 }, '8': { x: 1, y: 2 } })
    expect(JSON.parse(store.get('graph_pins')!)).toEqual([
      [8, 1, 2],
      [7, 11, 0]
    ])
  })

  it('rejects numbers that are not finite and ids that are not whole', async () => {
    await expect(call('graph:pins-set', { id: 1, x: Infinity, y: 0 })).rejects.toThrow()
    await expect(call('graph:pins-set', { id: 1, x: 0, y: NaN })).rejects.toThrow()
    await expect(call('graph:pins-set', { id: 1.5, x: 0, y: 0 })).rejects.toThrow()
    expect(await call('graph:pins-get')).toEqual({})
  })

  it('empties on clear', async () => {
    await call('graph:pins-set', { id: 1, x: 1, y: 1 })
    await call('graph:pins-set', { clear: true })
    expect(await call('graph:pins-get')).toEqual({})
  })

  it('keeps at most 2000, dropping the oldest', async () => {
    for (let i = 1; i <= 2001; i++) await call('graph:pins-set', { id: i, x: i, y: i })
    const all = (await call('graph:pins-get')) as Record<string, unknown>
    expect(Object.keys(all)).toHaveLength(2000)
    expect(all['1']).toBeUndefined()
    // Re-pinning an old idea saves it from being the next to go.
    await call('graph:pins-set', { id: 2, x: 0, y: 0 })
    await call('graph:pins-set', { id: 5000, x: 0, y: 0 })
    const later = (await call('graph:pins-get')) as Record<string, unknown>
    expect(later['2']).toBeTruthy()
    expect(later['3']).toBeUndefined()
    expect(all['2001']).toEqual({ x: 2001, y: 2001 })
  })

  it('reads a damaged store as empty', async () => {
    store.set('graph_pins', 'nonsense')
    expect(await call('graph:pins-get')).toEqual({})
  })
})
