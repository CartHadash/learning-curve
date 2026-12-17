import { describe, expect, it } from 'vitest'
import {
  addThrown,
  isThrowKey,
  questionKey,
  readThrown,
  throwKey,
  THROWN_MAX
} from '../../src/core/home/own-notes'

// Made-up data only.
describe('thrown-away start-screen notes', () => {
  it('keys each kind so a changed mistake or moved deadline counts as new', () => {
    expect(throwKey({ kind: 'fading', ideaId: 7, name: 'x', area: null })).toBe('fading:7')
    expect(throwKey({ kind: 'mistake', pattern: 'p', label: 'l', count: 2 })).toBe('mistake:p:2')
    expect(
      throwKey({ kind: 'deadline', key: 'own:1', title: 't', due: '2026-12-20', colour: null })
    ).toBe('deadline:own:1:2026-12-20')
    expect(questionKey('Why?')).toBe('q:Why?')
  })

  it('accepts only note keys of a sane length', () => {
    expect(isThrowKey('q:Why?')).toBe(true)
    expect(isThrowKey('fading:3')).toBe(true)
    for (const bad of ['', 'q:', 'other:1', 42, null, `q:${'x'.repeat(300)}`])
      expect(isThrowKey(bad)).toBe(false)
  })

  it('reads anything malformed as nothing thrown', () => {
    for (const raw of [null, '', 'nope', '{}', '[1,2]']) expect(readThrown(raw)).toEqual([])
    expect(readThrown('["q:a",3,"fading:1"]')).toEqual(['q:a', 'fading:1'])
  })

  it('keeps thrown questions however many own-note keys pile up', () => {
    const own = Array.from({ length: THROWN_MAX }, (_, i) => `mistake:p:${i}`)
    const next = addThrown(['q:keep', ...own], 'mistake:p:new')
    expect(next).toContain('q:keep')
    expect(next.filter((k) => k.startsWith('mistake:'))).toHaveLength(THROWN_MAX)
  })

  it('adds a key once, newest last, and drops the oldest past the cap', () => {
    expect(addThrown(['q:a', 'q:b'], 'q:a')).toEqual(['q:b', 'q:a'])
    const full = Array.from({ length: THROWN_MAX }, (_, i) => `q:${i}`)
    const next = addThrown(full, 'q:new')
    expect(next).toHaveLength(THROWN_MAX)
    expect(next[0]).toBe('q:1')
    expect(next.at(-1)).toBe('q:new')
  })
})
