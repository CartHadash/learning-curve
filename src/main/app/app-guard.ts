/**
 * Keeps the window on the app's own page. A file dropped on the window, or a link in a lesson,
 * must never load in the window that holds the `window.lc` bridge, and a request to the main
 * process is answered only when it comes from the app's own page. No Electron import here, so
 * the rules are unit-tested with plain objects.
 */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Where the app's page lives: the dev server in development, the built index.html otherwise. */
export interface AppPages {
  devUrl?: string
  indexFile: string
}

const parse = (url: string): URL | null => {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

/** Whether an address is the app's own page (any hash or query: the screens live in the hash). */
export function isAppUrl(url: string, pages: AppPages): boolean {
  const u = parse(url)
  if (!u) return false
  if (pages.devUrl) {
    const dev = parse(pages.devUrl)
    if (dev && u.origin === dev.origin && u.protocol.startsWith('http')) return true
  }
  if (u.protocol !== 'file:') return false
  u.hash = ''
  u.search = ''
  try {
    return fileURLToPath(u.href) === resolve(pages.indexFile)
  } catch {
    return false
  }
}

/** Links the app hands to the Mac's browser: https only. */
export const opensExternally = (url: string): boolean => parse(url)?.protocol === 'https:'

// ipcMain's own listener type takes `any` arguments; this matches it without importing Electron.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Listener = (event: any, ...args: any[]) => unknown

/** The part of ipcMain the guard wraps. */
export interface HandleRegistry {
  handle: (channel: string, listener: Listener) => void
}

interface SenderEvent {
  senderFrame?: { url: string; parent: unknown } | null
}

/**
 * Wraps `handle()` once, before anything registers, so every handler in the app checks who is
 * asking: only the app's own page in the window's top frame is answered.
 */
export function guardIpc(ipc: HandleRegistry, trusted: (url: string) => boolean): void {
  const original = ipc.handle.bind(ipc)
  ipc.handle = (channel, listener) =>
    original(channel, (event: SenderEvent, ...args: unknown[]) => {
      const frame = event?.senderFrame
      if (!frame || frame.parent || !trusted(frame.url))
        throw new Error(`Refused ${channel}: the request did not come from the app's own page.`)
      return listener(event, ...args)
    })
}

/** The part of a webContents the guard sets up. */
export interface GuardedContents {
  on: (
    event: 'will-navigate',
    listener: (e: { preventDefault: () => void }, url: string) => void
  ) => void
  setWindowOpenHandler: (handler: (d: { url: string }) => { action: 'deny' | 'allow' }) => void
}

/**
 * Stops navigation away from the app's page (a dropped file, a link without a new window) and
 * turns every new-window request into an https link in the browser, or nothing.
 */
export function guardContents(
  contents: GuardedContents,
  trusted: (url: string) => boolean,
  openExternal: (url: string) => unknown
): void {
  contents.on('will-navigate', (e, url) => {
    if (!trusted(url)) e.preventDefault()
  })
  contents.setWindowOpenHandler(({ url }) => {
    if (opensExternally(url)) void Promise.resolve(openExternal(url)).catch(() => undefined)
    return { action: 'deny' }
  })
}
