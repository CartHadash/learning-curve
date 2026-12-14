import { useCallback, useEffect, useState } from 'react'
import type { Appearance, AppearanceChange } from '../../../shared/ipc'

/** Sent on the window when a change is stored, so every screen holding the settings follows it. */
export const APPEARANCE_CHANGED = 'lc:appearance-changed'
const CHANGED = APPEARANCE_CHANGED

/**
 * The start screen's Appearance settings (start screen and living graph design 2026-12-04). Read
 * when mounted and again whenever the window regains focus. A change stored through any copy of
 * this hook is announced on the window, so the others (the start screen, the tour) follow it at
 * once, without waiting for a reload or a focus change.
 */
export function useAppearance(): {
  value: Appearance | null
  set: (p: AppearanceChange) => Promise<void>
} {
  const [value, setValue] = useState<Appearance | null>(null)

  useEffect(() => {
    let live = true
    const load = (): void => {
      void window.lc.invoke('appearance:get', undefined).then(
        (v) => live && setValue(v),
        () => undefined
      )
    }
    const changed = (e: Event): void => {
      if (live) setValue((e as CustomEvent<Appearance>).detail)
    }
    load()
    window.addEventListener('focus', load)
    window.addEventListener(CHANGED, changed)
    return () => {
      live = false
      window.removeEventListener('focus', load)
      window.removeEventListener(CHANGED, changed)
    }
  }, [])

  const set = useCallback(async (p: AppearanceChange): Promise<void> => {
    // Shown at once; the stored answer replaces it (it may drop an unknown topic).
    setValue((v) => (v ? { ...v, ...p, look: { ...v.look, ...p.look } } : v))
    const stored = await window.lc.invoke('appearance:set', p)
    setValue(stored)
    if (stored) window.dispatchEvent(new CustomEvent<Appearance>(CHANGED, { detail: stored }))
  }, [])

  return { value, set }
}
