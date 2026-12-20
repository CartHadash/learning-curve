/**
 * The code editor's Run button: his code runs in Learning Curve's own Python (2026-12-02), and
 * the other languages with the tools Toolchains finds or installs (2026-12-15).
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { BrowserWindow, app } from 'electron'
import { KIT_EVENT } from '../../shared/ipc'
import type { UsageRecorder } from '../usage/usage-ipc'
import { CodeRunner, findPython } from './code-runner'
import { registerCodeHandlers } from './code-ipc'
import { Toolchains, execProgram } from './toolchains'

/**
 * The Node.js program the app carries for JavaScript and TypeScript (scripts/fetch-node.mjs puts
 * it in resources/node), beside the Swift helpers. Electron's own Node.js can't be sandboxed, so
 * without this one JavaScript and TypeScript don't run at all (security review 2026-12-18).
 */
function nodePath(): string | undefined {
  const p = app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'node', 'node')
    : join(app.getAppPath(), 'resources', 'node', 'node')
  if (existsSync(p)) return p
  if (!app.isPackaged)
    console.warn('No resources/node/node: run `npm run fetch:node` for JavaScript and TypeScript.')
  return undefined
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

export function registerCode(deps: { count: UsageRecorder['count'] }): CodeRunner {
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
    node: nodePath(),
    // Runs never read the app's data (lessons, keys' store, history), only its kits and Python.
    sandbox: {
      appData: userData,
      readable: [join(userData, 'toolchains'), join(userData, 'python')]
    }
  })
  registerCodeHandlers({ runner: codeRunner, kits, count: deps.count })
  // Code still running when he quits stops with the app, never left using the CPU.
  app.on('before-quit', () => codeRunner.stopAll())
  return codeRunner
}
