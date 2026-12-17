/** IPC and Electron wiring for in-app updates (docs/plans/2026-12-17-updater.md). */
import { execFile, spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { UPDATE_EVENT, type Channel, type Req, type Res } from '../../shared/ipc'
import { UPDATE_PUBLIC_KEY } from '../../core/update/public-key'
import { Updater } from './updater'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

/** The running app's bundle, when it runs as …/Something.app; null in dev. */
function bundlePath(): string | null {
  const bundle = dirname(dirname(dirname(app.getPath('exe'))))
  return app.isPackaged && bundle.endsWith('.app') ? bundle : null
}

/**
 * GitHub through Node's fetch; with a test feed (LC_UPDATE_FEED), its file:// addresses are read
 * from disk. Every download still has to carry his signature.
 */
const fetchWithFeed: typeof fetch = async (input, init) => {
  const url = String(input)
  if (!url.startsWith('file://')) return fetch(input, init)
  const path = fileURLToPath(url)
  await stat(path) // a missing file fails here, as a missing download would
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream)
}

export function registerUpdates(o: {
  settings: { get(key: string): string | null; set(key: string, value: string | null): void }
  trial: boolean
}): Updater {
  const feed = process.env['LC_UPDATE_FEED'] || undefined
  const updater = new Updater({
    version: app.getVersion(),
    arch: process.arch,
    // Never in dev or the Trial, unless a test feed is set.
    publicKey: (app.isPackaged && !o.trial) || feed ? UPDATE_PUBLIC_KEY : '',
    bundle: bundlePath(),
    dir: join(app.getPath('userData'), 'updates'),
    settings: o.settings,
    fetch: fetchWithFeed,
    ...(feed ? { feed } : {}),
    run: (file, args) =>
      new Promise((resolve, reject) =>
        execFile(file, args, { timeout: 5 * 60_000 }, (err, out) =>
          err ? reject(err) : resolve(String(out))
        )
      ),
    spawnDetached: (file, args) => spawn(file, args, { detached: true, stdio: 'ignore' }).unref(),
    openPath: (path) => shell.openPath(path),
    quit: () => app.quit(),
    pid: process.pid,
    send: (state) => {
      for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed()) w.webContents.send(UPDATE_EVENT, state)
    }
  })
  handle('update:state', () => updater.current)
  handle('update:install', () => void updater.install())
  handle('update:dismiss', () => updater.dismiss())
  handle('update:checks', () => updater.checksOn)
  handle('update:set-checks', ({ on }) => updater.setChecks(on))
  void updater.start()
  app.on('before-quit', () => updater.stop())
  return updater
}
