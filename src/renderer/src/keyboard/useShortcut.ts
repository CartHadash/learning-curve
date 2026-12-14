import { useEffect, useLayoutEffect, useRef } from 'react'
import { findShortcut, isTypingTarget, type KeyLike, type ShortcutId } from './shortcuts'

/** While a modal sheet is open, keys belong to it, not to the lesson behind. */
const modalOpen = (): boolean => document.querySelector('[aria-modal="true"]') !== null

/**
 * Runs `handler` when the shortcut `id` is pressed anywhere in the window. The latest handler is
 * kept in a ref (updated after each render), so components can pass inline functions without
 * re-adding the listener.
 */
export function useShortcut(id: ShortcutId, handler: () => void, enabled = true): void {
  const ref = useRef(handler)
  useLayoutEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || modalOpen()) return
      if (findShortcut(e, isTypingTarget(document.activeElement))?.id !== id) return
      e.preventDefault()
      ref.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [id, enabled])
}

/** Like useShortcut, for any key test (used for the 1–6 option keys). */
export function useKeys(test: (e: KeyLike, typing: boolean) => boolean, enabled = true): void {
  const ref = useRef(test)
  useLayoutEffect(() => {
    ref.current = test
  })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || modalOpen()) return
      if (ref.current(e, isTypingTarget(document.activeElement))) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
