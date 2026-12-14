// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  findShortcut,
  isTypingTarget,
  optionIndexForKey,
  SHORTCUTS,
  type KeyLike
} from '../../src/renderer/src/keyboard/shortcuts'

const key = (k: string, over: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...over
})

describe('findShortcut', () => {
  it('matches ⌘ shortcuts even while typing', () => {
    expect(findShortcut(key('n', { metaKey: true }), true)?.id).toBe('new-lesson')
    expect(findShortcut(key('\\', { metaKey: true }), false)?.id).toBe('toggle-sidebar')
    expect(findShortcut(key('Enter', { metaKey: true }), true)?.id).toBe('submit-check')
  })

  it('matches bare keys only when not typing', () => {
    expect(findShortcut(key('?', { shiftKey: true }), false)?.id).toBe('help')
    expect(findShortcut(key('?', { shiftKey: true }), true)).toBeNull()
    expect(findShortcut(key('/'), false)?.id).toBe('focus-message')
    expect(findShortcut(key('/'), true)).toBeNull()
  })

  it('ignores a bare key held with ⌘ or ⌥, and a ⌘ shortcut pressed without ⌘', () => {
    expect(findShortcut(key('/', { metaKey: true }), false)).toBeNull()
    expect(findShortcut(key('/', { altKey: true }), false)).toBeNull()
    expect(findShortcut(key('n'), false)).toBeNull()
  })
})

describe('optionIndexForKey', () => {
  it('maps 1–6 to options that exist, only when not typing and with no modifiers', () => {
    expect(optionIndexForKey(key('1'), false, 4)).toBe(0)
    expect(optionIndexForKey(key('4'), false, 4)).toBe(3)
    expect(optionIndexForKey(key('5'), false, 4)).toBeNull()
    expect(optionIndexForKey(key('2'), true, 4)).toBeNull()
    expect(optionIndexForKey(key('2', { metaKey: true }), false, 4)).toBeNull()
    expect(optionIndexForKey(key('a'), false, 4)).toBeNull()
  })
})

describe('isTypingTarget', () => {
  it('counts text fields and editable areas, not radio buttons or buttons', () => {
    const make = (html: string): Element => {
      const d = document.createElement('div')
      d.innerHTML = html
      return d.firstElementChild!
    }
    expect(isTypingTarget(make('<textarea></textarea>'))).toBe(true)
    expect(isTypingTarget(make('<input type="text">'))).toBe(true)
    expect(isTypingTarget(make('<div contenteditable="true"></div>'))).toBe(true)
    expect(isTypingTarget(make('<input type="radio">'))).toBe(false)
    expect(isTypingTarget(make('<button></button>'))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })

  it('⌘1 to ⌘5 open the five tabs', () => {
    const tabs = SHORTCUTS.filter((s) => s.id.startsWith('tab-'))
    expect(tabs.map((s) => [s.id, s.key, s.mod, s.display])).toEqual([
      ['tab-1', '1', true, '⌘ 1'],
      ['tab-2', '2', true, '⌘ 2'],
      ['tab-3', '3', true, '⌘ 3'],
      ['tab-4', '4', true, '⌘ 4'],
      ['tab-5', '5', true, '⌘ 5']
    ])
  })
})
