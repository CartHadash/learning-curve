import { describe, expect, it } from 'vitest'
import {
  dataItems,
  START_FRESH_PHRASE,
  START_FRESH_PHRASES,
  confirmsStartFresh
} from '../../src/core/app/data-items'

describe('data items', () => {
  it('lists the app data that exists, in order, and nothing else', () => {
    const present = new Set(['/d/learning-curve.db', '/d/learning-curve.db-wal', '/d/uploads'])
    expect(dataItems('/d', (p) => present.has(p))).toEqual([
      '/d/learning-curve.db',
      '/d/learning-curve.db-wal',
      '/d/uploads'
    ])
  })

  it('covers printed papers and the page cache too', () => {
    expect(dataItems('/d', () => true)).toEqual([
      '/d/learning-curve.db',
      '/d/learning-curve.db-wal',
      '/d/learning-curve.db-shm',
      '/d/uploads',
      '/d/telegram',
      '/d/papers',
      '/d/page-cache'
    ])
  })

  it('needs the exact phrase', () => {
    expect(START_FRESH_PHRASE).toBe('start fresh')
    expect(confirmsStartFresh('start fresh')).toBe(true)
    expect(confirmsStartFresh('  Start Fresh ')).toBe(true)
    expect(confirmsStartFresh('start')).toBe(false)
    expect(confirmsStartFresh('start fresh please')).toBe(false)
  })

  it('takes the phrase in Russian too, so a Russian screen never asks for English words', () => {
    expect(START_FRESH_PHRASES.ru).toBe('начать заново')
    expect(confirmsStartFresh('Начать заново')).toBe(true)
    expect(confirmsStartFresh('начать')).toBe(false)
  })
})
