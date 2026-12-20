import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
import { Haptic } from '../../src/main/app/haptic'

function fake(): {
  child: EventEmitter & {
    stdin: EventEmitter & { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> }
    kill: ReturnType<typeof vi.fn>
  }
  start: ReturnType<typeof vi.fn>
} {
  const stdin = Object.assign(new EventEmitter(), { write: vi.fn(), end: vi.fn() })
  const child = Object.assign(new EventEmitter(), { stdin, kill: vi.fn() })
  return { child, start: vi.fn(() => child) }
}

describe('Haptic', () => {
  it('starts the helper on the first tap only, and writes one line per tap', () => {
    const { child, start } = fake()
    const h = new Haptic('/bin/lc-haptic', start as never)
    expect(start).not.toHaveBeenCalled()
    h.tap()
    h.tap()
    expect(start).toHaveBeenCalledTimes(1)
    expect(child.stdin.write).toHaveBeenCalledTimes(2)
    expect(child.stdin.write).toHaveBeenCalledWith('tap\n')
  })

  it('is silent and never tries again when the helper cannot start', () => {
    const start = vi.fn(() => {
      throw new Error('ENOENT')
    })
    const h = new Haptic('/missing', start as never)
    expect(() => h.tap()).not.toThrow()
    h.tap()
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('stops trying once the helper has ended or failed', () => {
    const { child, start } = fake()
    const h = new Haptic('/bin/lc-haptic', start as never)
    h.tap()
    child.emit('exit', 1)
    h.tap()
    expect(start).toHaveBeenCalledTimes(1)
    expect(child.stdin.write).toHaveBeenCalledTimes(1)
  })

  it('closing tells the helper to quit and ends it', () => {
    const { child, start } = fake()
    const h = new Haptic('/bin/lc-haptic', start as never)
    h.tap()
    h.close()
    expect(child.stdin.end).toHaveBeenCalledWith('quit\n')
    expect(child.kill).toHaveBeenCalled()
    h.tap()
    expect(start).toHaveBeenCalledTimes(1)
  })
})
