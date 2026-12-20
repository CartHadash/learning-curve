import { describe, expect, it } from 'vitest'
import {
  filterSessions,
  resumeTarget,
  splitArchived
} from '../../src/renderer/src/components/sessionFilter'
import { loadSessionFilter, saveSessionFilter } from '../../src/renderer/src/components/menu-pref'
import type { Session } from '../../src/core/types'

const s = (id: string, title: string, kind: 'lesson' | 'practice'): Session =>
  ({ id, title, kind, phase: 'teaching', updatedAt: '2026-11-19T10:00:00Z' }) as Session

const all = [
  s('a', 'Help me with vectors', 'lesson'),
  s('b', 'Where a line meets a plane', 'lesson'),
  s('c', 'Practice: vectors and planes', 'practice')
]

describe('filterSessions', () => {
  it('finds lessons by title, ignoring case and spaces around the words', () => {
    expect(filterSessions(all, '  Vectors ', 'all').map((x) => x.id)).toEqual(['a', 'c'])
  })

  it('keeps only teaching lessons or only practice', () => {
    expect(filterSessions(all, '', 'teach').map((x) => x.id)).toEqual(['a', 'b'])
    expect(filterSessions(all, '', 'practice').map((x) => x.id)).toEqual(['c'])
  })

  it('lists projects apart: teach leaves them out, project keeps only them, all has them', () => {
    const list = [
      ...all,
      { ...s('p', 'A weather station', 'lesson'), isProject: true },
      { ...s('q', 'Old lesson', 'lesson'), isProject: false }
    ]
    expect(filterSessions(list, '', 'project').map((x) => x.id)).toEqual(['p'])
    expect(filterSessions(list, '', 'teach').map((x) => x.id)).toEqual(['a', 'b', 'q'])
    expect(filterSessions(list, '', 'practice').map((x) => x.id)).toEqual(['c'])
    expect(filterSessions(list, '', 'all')).toHaveLength(5)
    expect(filterSessions(list, 'weather', 'project').map((x) => x.id)).toEqual(['p'])
  })

  it('remembers the project filter, and reads an unknown stored one as all', () => {
    const mem = new Map<string, string>()
    const store = (): Storage =>
      ({
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, v)
      }) as Storage
    saveSessionFilter('project', store)
    expect(loadSessionFilter(store)).toBe('project')
    mem.set('lc.sessionFilter', 'nonsense')
    expect(loadSessionFilter(store)).toBe('all')
  })

  it('keeps everything for a blank search', () => {
    expect(filterSessions(all, '   ', 'all')).toHaveLength(3)
  })
})

describe('splitArchived', () => {
  it('keeps archived chats apart, each list in its original order', () => {
    const list = [
      { ...all[0], archivedAt: null },
      { ...all[1], archivedAt: '2026-12-03T09:00:00Z' },
      { ...all[2] },
      { ...all[0], id: 'd', archivedAt: '2026-12-02T09:00:00Z' }
    ]
    const { active, archived } = splitArchived(list)
    expect(active.map((x) => x.id)).toEqual(['a', 'c'])
    expect(archived.map((x) => x.id)).toEqual(['b', 'd'])
  })
})

describe('resumeTarget', () => {
  it('is the newest unfinished chat that is not archived', () => {
    const list = [
      { ...all[0], id: 'x', archivedAt: '2026-12-03' },
      { ...all[1], phase: 'done' as const },
      { ...all[2] }
    ]
    expect(resumeTarget(list)?.id).toBe('c')
    expect(resumeTarget([list[0], list[1]])).toBeNull()
  })
})

describe('the remembered filter', () => {
  const memory = (): (() => Pick<Storage, 'getItem' | 'setItem'>) => {
    const map = new Map<string, string>()
    return () => ({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) })
  }

  it('remembers the choice', () => {
    const store = memory()
    saveSessionFilter('teach', store)
    expect(loadSessionFilter(store)).toBe('teach')
  })

  it('falls back to All when storage fails or holds something unknown', () => {
    const broken = (): never => {
      throw new Error('blocked')
    }
    expect(loadSessionFilter(broken)).toBe('all')
    expect(loadSessionFilter(() => ({ getItem: () => 'bogus', setItem: () => undefined }))).toBe(
      'all'
    )
    expect(() => saveSessionFilter('practice', broken)).not.toThrow()
  })
})
