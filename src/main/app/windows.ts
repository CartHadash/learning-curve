/**
 * The app's windows, apart from the ones that only work out of sight (printing a paper, trying a
 * visual). Code that asks "is a window open?" or sends updates to windows must use appWindows():
 * a hidden helper would otherwise count, and the Dock icon would open nothing.
 */
import { BrowserWindow } from 'electron'

const hidden = new WeakSet<BrowserWindow>()

export function markHidden(win: BrowserWindow): void {
  hidden.add(win)
}

export const appWindows = (): BrowserWindow[] =>
  BrowserWindow.getAllWindows().filter((w) => !hidden.has(w))
