import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { registerSubjectListHandlers } from '../../src/main/subjects/subjects-ipc'

const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)

beforeEach(() => {
  handlers.clear()
  registerSubjectListHandlers({
    profiles: { get: () => null, save: vi.fn() },
    subjects: { subjects: () => [], listAll: () => [], create: vi.fn(), setRemoved: vi.fn() },
    apply: vi.fn(),
    draft: vi.fn()
  } as never)
})

describe('subjects:add and subjects:remove input', () => {
  it('answer an undefined or empty payload with a plain error, not a crash', async () => {
    for (const p of [undefined, null, {}, { name: '  ' }, { name: 7 }])
      await expect(call('subjects:add', p)).rejects.toThrow(/name/i)
    await expect(call('subjects:remove', undefined)).rejects.toThrow()
  })
})
