import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { registerClaudeHandlers } from '../../src/main/processes/claude-ipc'
import type { ProcessRegistry } from '../../src/main/processes/process-registry'

const register = (notice: () => boolean): void =>
  registerClaudeHandlers({
    registry: { list: () => [] } as unknown as ProcessRegistry,
    stopLesson: () => undefined,
    swept: Promise.resolve([{ kind: 'paper-write', label: 'writing a paper' }]),
    notice
  })
const leftovers = async (): Promise<unknown> => handlers.get('claude:leftovers')!({}, undefined)

beforeEach(() => handlers.clear())

describe('claude:leftovers', () => {
  it('says what was stopped while Claude on his login teaches', async () => {
    register(() => true)
    expect(await leftovers()).toBe(
      'Claude was still working from last time (writing a paper). It has been stopped.'
    )
  })

  it('says nothing while another AI teaches', async () => {
    register(() => false)
    expect(await leftovers()).toBeNull()
  })
})
