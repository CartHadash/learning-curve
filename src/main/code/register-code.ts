/** The code editor's Run button: his code runs in Learning Curve's own Python (2026-12-02). */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { app } from 'electron'
import type { UsageRecorder } from '../usage/usage-ipc'
import { CodeRunner, findPython } from './code-runner'
import { registerCodeHandlers } from './code-ipc'

export function registerCode(deps: { count: UsageRecorder['count'] }): void {
  const codeRunner = new CodeRunner({
    python: () => findPython(app.getPath('userData'), homedir(), existsSync)
  })
  registerCodeHandlers({ runner: codeRunner, count: deps.count })
  // Code still running when he quits stops with the app, never left using the CPU.
  app.on('before-quit', () => codeRunner.stopAll())
}
