import { describe, expect, it, vi } from 'vitest'
import { eraseData } from '../../src/main/app/erase'

describe('eraseData', () => {
  it('stops everything, moves the data to the Bin and removes the brief job, refusing without the phrase', async () => {
    const order: string[] = []
    const deps = {
      dir: '/d',
      exists: (p: string) => p !== '/d/telegram',
      stop: () => void order.push('stop'),
      close: () => void order.push('close'),
      trash: async (p: string) => void order.push(`trash ${p}`),
      removeAgent: async () => void order.push('agent')
    }
    await expect(eraseData('start', deps)).rejects.toThrow(/start fresh/)
    expect(order).toEqual([])
    const moved = await eraseData('start fresh', deps)
    expect(order).toEqual([
      'stop',
      'agent',
      'close',
      'trash /d/learning-curve.db',
      'trash /d/learning-curve.db-wal',
      'trash /d/learning-curve.db-shm',
      'trash /d/uploads',
      'trash /d/papers',
      'trash /d/page-cache'
    ])
    expect(moved).toEqual({ moved: 6, failed: [] })
  })

  it('keeps going if the brief job cannot be removed', async () => {
    const trash = vi.fn(async () => undefined)
    await eraseData('start fresh', {
      dir: '/d',
      exists: () => true,
      stop: () => undefined,
      close: () => undefined,
      trash,
      removeAgent: async () => {
        throw new Error('launchctl failed')
      }
    })
    expect(trash).toHaveBeenCalledTimes(7)
  })
  it('keeps moving the rest when one item cannot be moved, and says which', async () => {
    const r = await eraseData('start fresh', {
      dir: '/d',
      exists: (p: string) =>
        !p.endsWith('telegram') && !p.endsWith('papers') && !p.endsWith('page-cache'),
      stop: () => undefined,
      close: () => undefined,
      trash: async (p: string) => {
        if (p.endsWith('uploads')) throw new Error('in use')
      },
      removeAgent: async () => undefined
    })
    expect(r.failed).toEqual(['/d/uploads'])
    expect(r.moved).toBe(3)
  })

  it('waits for running Claude to be stopped before closing the database', async () => {
    const order: string[] = []
    await eraseData('start fresh', {
      dir: '/d',
      exists: () => false,
      stop: async () => {
        await new Promise((r) => setTimeout(r, 20)) // ending Claude's process group
        order.push('claude stopped')
      },
      close: () => void order.push('close'),
      trash: async () => undefined,
      removeAgent: async () => undefined
    })
    expect(order).toEqual(['claude stopped', 'close'])
  })
})
