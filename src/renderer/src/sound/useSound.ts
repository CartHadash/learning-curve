import { useEffect, useRef, type RefObject } from 'react'
import type { Appearance } from '../../../shared/ipc'
import { APPEARANCE_CHANGED } from '../home/useAppearance'
import { configureSounds, loadSounds, playSound } from './sounds'

export { playSound }

/** Who wants the app quiet right now (voice dictation), so a sound never lands in a recording. */
const quiet = new Set<string>()

/** Keeps the app quiet while `on`, for the reason given; `false` lets go of that reason. */
export function setSoundQuiet(reason: string, on: boolean): void {
  if (on) quiet.add(reason)
  else quiet.delete(reason)
}

/** Whether anything asked for quiet. */
export const soundsQuiet = (): boolean => quiet.size > 0

function apply(a: Pick<Appearance, 'sounds' | 'soundVolume'> | null | undefined): void {
  const enabled = a?.sounds !== false && a != null
  configureSounds({ enabled, volume: a?.soundVolume ?? 30, muted: soundsQuiet })
  // The files are fetched once, soon after start, so the first click is already ready.
  if (enabled) void loadSounds()
}

/**
 * Starts the button sounds with the stored settings and keeps them following the settings screen.
 * The one delegated listener plays a click for every `.btn` button (a fuller press for the
 * primary ones), so no button needs wiring by hand. Nothing here listens to typing, hovering or
 * links, and nothing on the tour's stage can be clicked.
 */
export function startSounds(
  initial: Pick<Appearance, 'sounds' | 'soundVolume'> | null
): () => void {
  apply(initial)
  const changed = (e: Event): void => apply((e as CustomEvent<Appearance>).detail)
  const click = (e: MouseEvent): void => {
    const el = e.target instanceof Element ? e.target.closest('button.btn') : null
    if (!el || (el as HTMLButtonElement).disabled || el.closest('.tour-stage')) return
    playSound(el.classList.contains('btn-primary') ? 'press' : 'soft')
  }
  window.addEventListener(APPEARANCE_CHANGED, changed)
  document.addEventListener('click', click)
  return () => {
    window.removeEventListener(APPEARANCE_CHANGED, changed)
    document.removeEventListener('click', click)
  }
}

/**
 * Plays the "right" or "wrong" tone when a check's verdict arrives while the card is on screen
 * (never for one answered before it appeared, a "judge" verdict or a hidden copy on the tour).
 */
export function useVerdictSound(
  verdict: string | null | undefined,
  still: boolean,
  box: RefObject<HTMLElement | null>
): void {
  const played = useRef(still)
  useEffect(() => {
    if (played.current || (verdict !== 'correct' && verdict !== 'incorrect')) return
    played.current = true
    if (box.current?.closest('.tour-stage')) return
    playSound(verdict === 'correct' ? 'on' : 'off')
  }, [verdict, box])
}
