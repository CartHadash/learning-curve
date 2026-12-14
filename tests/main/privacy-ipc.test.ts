import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  }
}))

import { registerPrivacyHandlers } from '../../src/main/app/privacy-ipc'

const call = async (channel: string, p?: unknown): Promise<unknown> => handlers.get(channel)!({}, p)
const DATA = '/Users/u/Library/Application Support/Learning Curve'
let open: ReturnType<typeof vi.fn<(p: string) => Promise<string>>>

beforeEach(() => {
  handlers.clear()
  open = vi.fn(async () => '')
  registerPrivacyHandlers({
    dataDir: DATA,
    claudeDir: '/Users/u/.claude',
    codexDir: `${DATA}/codex`,
    home: '/Users/u',
    open
  })
})

describe('privacy IPC', () => {
  it('gives the three folders, shortened with ~', async () => {
    expect(await call('app:privacy-info')).toEqual({
      dataDir: '~/Library/Application Support/Learning Curve',
      claudeDir: '~/.claude',
      codexDir: '~/Library/Application Support/Learning Curve/codex'
    })
  })

  it('opens the full data folder in Finder', async () => {
    await call('app:show-data')
    expect(open).toHaveBeenCalledWith(DATA)
  })

  it('says so when Finder can’t open it', async () => {
    open.mockResolvedValueOnce('The file couldn’t be opened.')
    await expect(call('app:show-data')).rejects.toThrow('Finder couldn’t open the folder.')
  })
})
