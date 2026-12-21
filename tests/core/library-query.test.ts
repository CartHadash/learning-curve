import { describe, expect, it } from 'vitest'
import { diffLibrary, ftsQuery, parsePageSpec, spotlightQuery } from '../../src/core/library/query'

describe('ftsQuery', () => {
  it('turns his words into a safe full-text query, the last word matching as a prefix', () => {
    expect(ftsQuery('dot product of vectors')).toBe('"dot" AND "product" AND "of" AND "vectors"*')
    expect(ftsQuery('TCP/IP "handshake" -- OR NEAR(')).toBe(
      '"tcp" AND "ip" AND "handshake" AND "or" AND "near"*'
    )
    expect(ftsQuery('  ¿  ')).toBeNull()
  })

  it('also tries the other spelling, since his textbooks are often American', () => {
    expect(ftsQuery('normalisation')).toBe('("normalisation"* OR "normalization"*)')
    expect(ftsQuery('analyse colour centre')).toBe(
      '("analyse" OR "analyze") AND ("colour" OR "color") AND ("centre"* OR "center"*)'
    )
    expect(ftsQuery('organized')).toBe('("organized"* OR "organised"*)')
  })
})

describe('parsePageSpec', () => {
  it('reads single pages, ranges and lists, capped', () => {
    expect(parsePageSpec('12', 5)).toEqual([12])
    expect(parsePageSpec('12-14, 20', 5)).toEqual([12, 13, 14, 20])
    expect(parsePageSpec('1-100', 5)).toEqual([1, 2, 3, 4, 5])
    expect(parsePageSpec('x', 5)).toEqual([])
  })
})

describe('diffLibrary', () => {
  it('indexes new and changed files, skips unchanged ones, and removes files that are gone', () => {
    const known = [
      { path: '/a.pdf', size: 10, mtimeMs: 1, status: 'indexed' as const },
      { path: '/b.pdf', size: 10, mtimeMs: 1, status: 'indexed' as const },
      { path: '/c.pdf', size: 10, mtimeMs: 1, status: 'indexed' as const },
      { path: '/d.pdf', size: 10, mtimeMs: 1, status: 'pending' as const }
    ]
    const found = [
      { path: '/a.pdf', size: 10, mtimeMs: 1 },
      { path: '/b.pdf', size: 12, mtimeMs: 2 },
      { path: '/d.pdf', size: 10, mtimeMs: 1 },
      { path: '/e.pdf', size: 5, mtimeMs: 3 }
    ]
    const d = diffLibrary(known, found)
    expect(d.toIndex.map((f) => f.path).sort()).toEqual(['/b.pdf', '/d.pdf', '/e.pdf'])
    expect(d.toRemove).toEqual(['/c.pdf'])
  })

  it('keeps files under a folder that could not be read (an unplugged drive)', () => {
    const known = [
      { path: '/Volumes/USB/a.pdf', size: 1, mtimeMs: 1, status: 'indexed' as const },
      { path: '/Volumes/USB2/b.pdf', size: 1, mtimeMs: 1, status: 'indexed' as const },
      { path: '/lib/sub/c.pdf', size: 1, mtimeMs: 1, status: 'indexed' as const }
    ]
    const d = diffLibrary(known, [], ['/Volumes/USB', '/lib/sub/'])
    // A folder whose name only starts the same (USB2) is not the unreadable one.
    expect(d.toRemove).toEqual(['/Volumes/USB2/b.pdf'])
  })
})

describe('spotlightQuery', () => {
  it('looks in his Python files and notebooks as well as PDFs', () => {
    const q = spotlightQuery('stack pop')!
    expect(q).toContain('com.adobe.pdf')
    expect(q).toContain('*.py')
    expect(q).toContain('*.ipynb')
  })
})
