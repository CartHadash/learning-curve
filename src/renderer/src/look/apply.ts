/**
 * Puts the learner's look on the page ("Your look" in Settings, new look design 2026-12-10): the
 * two hues and the strength every colour is worked out from, the font variables, and the sand
 * tiles. main.tsx does it once before the first screen is drawn; after that the app follows every
 * stored change.
 */
import type { Appearance } from '../../../shared/ipc'
import { SAND_AMOUNTS, choiceVars, readLookChoice, type LookChoice } from '../../../shared/look'
import { APPEARANCE_CHANGED } from '../home/useAppearance'
import { paintSandTiles } from '../sand/tiles'

/** The sand amount each page was last painted with: tiles are only redrawn when it changes. */
const painted = new WeakMap<HTMLElement, number>()

export function applyLook(choice: LookChoice, root: HTMLElement = document.documentElement): void {
  for (const [name, value] of choiceVars(choice)) root.style.setProperty(name, value)
  const amount = SAND_AMOUNTS[choice.sand]
  // Read by the sand drawn live on a canvas (the lesson's learning curve).
  root.style.setProperty('--sand-amount', String(amount))
  if (painted.get(root) !== amount) {
    painted.set(root, amount)
    paintSandTiles(root, amount)
  }
}

/** Solid surfaces: with it on, glass becomes the plain card it would otherwise blur. */
export function applySolid(on: boolean, root: HTMLElement = document.documentElement): void {
  root.toggleAttribute('data-solid', on)
}

/** Follows every change stored through useAppearance. Returns the way to stop. */
export function followLook(root: HTMLElement = document.documentElement): () => void {
  const changed = (e: Event): void => {
    const stored = (e as CustomEvent<Appearance | null>).detail
    if (!stored) return
    applyLook(readLookChoice(stored.look), root)
    applySolid(!!stored.solid, root)
  }
  window.addEventListener(APPEARANCE_CHANGED, changed)
  return () => window.removeEventListener(APPEARANCE_CHANGED, changed)
}
