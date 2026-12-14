/**
 * The hidden window a visual is tried in (visual skills design 2026-12-10, §5). It has a session of
 * its own, kept in memory, with nothing in it but the page; no preload, no way to open anything.
 */
import { randomUUID } from 'node:crypto'
import { BrowserWindow, session } from 'electron'
import type { PageDriver } from '../../core/engine/visual-check'
import { markHidden } from '../app/windows'
import { serveDemo } from './demo-protocol'

export interface HiddenPage extends PageDriver {
  win: BrowserWindow
}

export function hiddenPage(): HiddenPage {
  const partition = `visual-check-${randomUUID()}`
  const own = session.fromPartition(partition) // no "persist:", so it lives in memory only
  const win = new BrowserWindow({
    show: false,
    width: 640,
    height: 900,
    useContentSize: true,
    frame: false,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Hidden pages are slowed down by default, and an alert() would wait for a click.
      backgroundThrottling: false,
      disableDialogs: true
    }
  })
  markHidden(win)
  // Nothing to ask for and nothing to save: a page that tries is refused, as it is in a lesson.
  own.setPermissionRequestHandler((_page, _permission, answer) => answer(false))
  own.setPermissionCheckHandler(() => false)
  own.on('will-download', (e) => e.preventDefault())
  const page = win.webContents
  const refused: string[] = []
  page.setWindowOpenHandler(() => ({ action: 'deny' }))
  page.on('will-navigate', (e) => e.preventDefault())
  page.on('console-message', (e) => {
    // Errors the page throws are already collected inside it; these are the browser's own.
    if (e.level === 'error' && !e.message.startsWith('Uncaught')) refused.push(e.message)
  })

  return {
    win,
    open: async (html) => {
      own.protocol.handle('lc-demo', (req) =>
        serveDemo(req.url, (id) => (id === 'check' ? html : null))
      )
      await win.loadURL('lc-demo://check/')
    },
    call: (expression) => page.executeJavaScript(expression),
    width: async (px) => {
      win.setContentSize(px, 900)
      for (let i = 0; i < 40; i++) {
        if ((await page.executeJavaScript('innerWidth')) === px) return
        await new Promise((r) => setTimeout(r, 25))
      }
    },
    errors: () => refused,
    close: () => {
      if (win.isDestroyed()) return
      // A page stuck in a loop never hears a polite request to close.
      page.forcefullyCrashRenderer()
      win.destroy()
      own.protocol.unhandle('lc-demo')
    }
  }
}
