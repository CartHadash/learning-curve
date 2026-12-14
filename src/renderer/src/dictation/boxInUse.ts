/**
 * Which message box the dictation dot lives in (fix run A, 2026-12-13). A screen can hold
 * several boxes, the lesson's own and a check's answer, but there is one dot: it sits in the
 * box he last put the cursor in, and until he picks one, in the last box on the screen.
 */
import { useSyncExternalStore } from 'react'

const boxes = new Map<string, HTMLElement>()
const watchers = new Set<() => void>()
let picked: string | null = null
let inUse: string | null = null

function settle(): void {
  let next = picked !== null && boxes.has(picked) ? picked : null
  if (next === null)
    for (const [id, el] of boxes) {
      const last = next === null ? null : boxes.get(next)!
      if (!last || last.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) next = id
    }
  if (next === inUse) return
  inUse = next
  watchers.forEach((tell) => tell())
}

/** A box with a place for the dot came on screen. Returns how to take it away again. */
export function addBox(id: string, el: HTMLElement): () => void {
  boxes.set(id, el)
  settle()
  return () => {
    boxes.delete(id)
    if (picked === id) picked = null
    settle()
  }
}

/** He put the cursor in this box. */
export function pickBox(id: string): void {
  picked = id
  settle()
}

function watch(tell: () => void): () => void {
  watchers.add(tell)
  return () => watchers.delete(tell)
}

/** Whether the dot is in this box now. */
export function useBoxInUse(id: string): boolean {
  return useSyncExternalStore(watch, () => inUse === id)
}
