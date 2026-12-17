/**
 * The code editor's Run button: his code runs in Learning Curve's own Python (2026-12-02), and
 * the other languages with the tools Toolchains finds or installs (2026-12-15).
 */
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { BrowserWindow, app, utilityProcess } from 'electron'
import { KIT_EVENT } from '../../shared/ipc'
import type { UsageRecorder } from '../usage/usage-ipc'
import { CodeRunner, findPython, type ChildLike, type NodeSpawn } from './code-runner'
import { registerCodeHandlers } from './code-ipc'
import { Toolchains, execProgram } from './toolchains'

/**
 * JavaScript and TypeScript run in an Electron utility process: the app's own Node.js, which
 * works in the packed app, where the RunAsNode fuse is off. It looks to the runner like a
 * spawned program, and is stopped with SIGKILL.
 */
const utilityNode: NodeSpawn = (script, args, opts) => {
  const child = utilityProcess.fork(join(opts.cwd, script), args, {
    cwd: opts.cwd,
    env: opts.env,
    stdio: 'pipe',
    serviceName: 'Learning Curve code run'
  })
  const like = new EventEmitter() as ChildLike
  // Node streams at run time; Electron's types name only their reading side.
  like.stdout = child.stdout as Readable | null
  like.stderr = child.stderr as Readable | null
  let open = 2
  let exitCode: number | null = null
  let exited = false
  const maybeClose = (): void => {
    if (exited && open === 0) like.emit('close', exitCode)
  }
  for (const s of [like.stdout, like.stderr]) {
    if (!s) open--
    else s.once('close', () => (open--, maybeClose()))
  }
  child.once('spawn', () => (like.pid = child.pid))
  child.once('exit', (code) => {
    exited = true
    exitCode = code
    like.emit('exit', code)
    maybeClose()
  })
  like.kill = () => {
    try {
      if (child.pid) process.kill(child.pid, 'SIGKILL')
      else child.kill()
    } catch {
      // already gone
    }
  }
  return like
}

/** TypeScript's compiler file, outside app.asar in the packed app (it is unpacked there). */
function typescriptPath(): string | undefined {
  try {
    const p = require.resolve('typescript')
    const unpacked = p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
    return existsSync(unpacked) ? unpacked : p
  } catch {
    return undefined
  }
}

export function registerCode(deps: { count: UsageRecorder['count'] }): void {
  const userData = app.getPath('userData')
  const python = (): string => findPython(userData, homedir(), existsSync)
  const kits = new Toolchains({
    root: join(userData, 'toolchains'),
    home: homedir(),
    arch: process.arch === 'arm64' ? 'arm64' : 'x64',
    exec: execProgram,
    exists: existsSync,
    // Node's own fetch: it hands back each redirect, so every hop is checked (kits.ts).
    fetch: (url, init) => fetch(url, init),
    python: () => {
      const path = python()
      return { path, own: path.startsWith(userData) }
    },
    onChange: (s) => {
      for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed()) w.webContents.send(KIT_EVENT, s)
    }
  })
  const codeRunner = new CodeRunner({
    python,
    kits,
    typescript: typescriptPath(),
    // Beside the kits, so Remove takes it away with .NET (kits.ts removeKit).
    dotnetHome: join(userData, 'toolchains', 'dotnet-home'),
    node: utilityNode,
    // Runs never read the app's data (lessons, keys' store, history), only its kits and Python.
    sandbox: {
      appData: userData,
      readable: [join(userData, 'toolchains'), join(userData, 'python')]
    }
  })
  registerCodeHandlers({ runner: codeRunner, kits, count: deps.count })
  // Code still running when he quits stops with the app, never left using the CPU.
  app.on('before-quit', () => codeRunner.stopAll())
}
