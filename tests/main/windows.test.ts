import { beforeEach, describe, expect, it, vi } from 'vitest'

const { all } = vi.hoisted(() => ({ all: [] as object[] }))
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => all } }))

import { appWindows, markHidden } from '../../src/main/app/windows'

beforeEach(() => void (all.length = 0))

describe('appWindows', () => {
  it("leaves out windows that only work out of sight, so they never count as the app's", () => {
    const main = {}
    const helper = {}
    all.push(helper, main)
    markHidden(helper as never)
    expect(appWindows()).toEqual([main])
    all.splice(1)
    // Only the helper is left: clicking the Dock icon must open a window.
    expect(appWindows()).toHaveLength(0)
  })
})
