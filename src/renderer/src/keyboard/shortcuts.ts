/**
 * Every keyboard shortcut in one list, so the cheat sheet and the handlers can never disagree.
 * Shortcuts with ⌘ work everywhere, even while typing; bare keys (like ? or /) only fire when he is
 * not typing in a field, so they never steal a character from an answer.
 */
export type ShortcutId =
  | 'new-lesson'
  | 'search'
  | 'toggle-sidebar'
  | 'focus-message'
  | 'help'
  | 'submit-check'
  | 'tab-1'
  | 'tab-2'
  | 'tab-3'
  | 'tab-4'
  | 'tab-5'

export interface Shortcut {
  id: ShortcutId
  /** The key as KeyboardEvent.key reports it (compared case-insensitively). */
  key: string
  /** Needs ⌘ (or Ctrl on other systems). */
  mod: boolean
  /** How the cheat sheet writes it. */
  display: string
  /** What it does, as a key under `app.shortcuts`. */
  label: ShortcutLabel
}

/** The cheat sheet's descriptions, worded in the dictionaries (`app.shortcuts.<label>`). */
export type ShortcutLabel =
  | 'new_lesson'
  | 'search'
  | 'toggle_sidebar'
  | 'focus_message'
  | 'submit_check'
  | 'tab_1'
  | 'tab_2'
  | 'tab_3'
  | 'tab_4'
  | 'tab_5'
  | 'help'
  | 'pick_option'
  | 'send'
  | 'leave'
  | 'flip_card'
  | 'grade_card'

export const SHORTCUTS: readonly Shortcut[] = [
  { id: 'new-lesson', key: 'n', mod: true, display: '⌘ N', label: 'new_lesson' },
  { id: 'search', key: 'k', mod: true, display: '⌘ K', label: 'search' },
  {
    id: 'toggle-sidebar',
    key: '\\',
    mod: true,
    display: '⌘ \\',
    label: 'toggle_sidebar'
  },
  {
    id: 'focus-message',
    key: '/',
    mod: false,
    display: '/',
    label: 'focus_message'
  },
  {
    id: 'submit-check',
    key: 'Enter',
    mod: true,
    display: '⌘ Return',
    label: 'submit_check'
  },
  { id: 'tab-1', key: '1', mod: true, display: '⌘ 1', label: 'tab_1' },
  { id: 'tab-2', key: '2', mod: true, display: '⌘ 2', label: 'tab_2' },
  { id: 'tab-3', key: '3', mod: true, display: '⌘ 3', label: 'tab_3' },
  { id: 'tab-4', key: '4', mod: true, display: '⌘ 4', label: 'tab_4' },
  { id: 'tab-5', key: '5', mod: true, display: '⌘ 5', label: 'tab_5' },
  { id: 'help', key: '?', mod: false, display: '?', label: 'help' }
]

/** Keys handled outside the list above, shown on the cheat sheet for completeness. */
export const OTHER_KEYS: ReadonlyArray<{ display: string; label: ShortcutLabel }> = [
  { display: '1 – 6', label: 'pick_option' },
  { display: 'Return', label: 'send' },
  { display: 'Esc', label: 'leave' },
  { display: 'Space', label: 'flip_card' },
  { display: '1 · 2 · 3', label: 'grade_card' }
]

export interface KeyLike {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

const NON_TYPING_INPUTS = new Set(['radio', 'checkbox', 'button', 'submit', 'reset', 'range'])

/** True when keys pressed now are meant as text: a text field, a textarea or an editable area. */
export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement) return !NON_TYPING_INPUTS.has(el.type)
  if (!(el instanceof HTMLElement)) return false
  const editable = el.getAttribute('contenteditable')
  return el.isContentEditable || (editable !== null && editable !== 'false')
}

const hasMod = (e: KeyLike): boolean => e.metaKey || e.ctrlKey

export function findShortcut(
  e: KeyLike,
  typing: boolean,
  list: readonly Shortcut[] = SHORTCUTS
): Shortcut | null {
  if (e.altKey) return null
  for (const s of list) {
    if (s.key.toLowerCase() !== e.key.toLowerCase()) continue
    if (s.mod !== hasMod(e)) continue
    if (!s.mod && typing) continue
    return s
  }
  return null
}

/** 1–6 pick an option: returns its 0-based index, or null if the key isn't one or he is typing. */
export function optionIndexForKey(e: KeyLike, typing: boolean, optionCount: number): number | null {
  if (typing || hasMod(e) || e.altKey || !/^[1-6]$/.test(e.key)) return null
  const i = Number(e.key) - 1
  return i < optionCount ? i : null
}
