/** IPC for signing in to Claude from the first page (first-run setup 2026-12-04). */
import { spawn } from 'node:child_process'
import { ipcMain } from 'electron'
import { appWindows } from '../app/windows'
import { SIGN_IN_EVENT, type Channel, type Req, type Res } from '../../shared/ipc'
import { claudeStatus, signInClaude } from '../ai/claude-status'
import { claudeEnv } from '../engine/claude-path'
import { SignIn } from './sign-in'
import type { UsageRecorder } from '../usage/usage-ipc'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

/** `usage` records the sign-in's steps for the usage report (first-run setup design §7). */
export function registerSignInHandlers(
  usage?: Pick<UsageRecorder, 'event'>,
  /** The Trial's own Claude login folder (null: his usual login). */
  configDir: string | null = null
): SignIn {
  const signIn = new SignIn({
    spawn: (file, args, opts) =>
      spawn(file, args, { env: opts.env, stdio: ['pipe', 'pipe', 'pipe'] }),
    claude: () => {
      // The claude installed on his Mac, which every lesson runs, so the login is the one lessons use.
      const path = signInClaude()
      if (!path) throw new Error('no claude')
      return path
    },
    env: () => claudeEnv(process.env, configDir),
    status: () => claudeStatus({ configDir }),
    now: () => Date.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    onState: (s) => {
      // Only a login that finished here: an account already signed in is not a sign-in.
      if (s.step === 'signed-in') usage?.event('signed-in')
      appWindows().forEach((w) => w.webContents.send(SIGN_IN_EVENT, s))
    }
  })
  handle('setup:sign-in-check', () => signIn.check())
  handle('setup:sign-in-start', () => {
    usage?.event('sign-in-started')
    signIn.start()
  })
  handle('setup:sign-in-cancel', () => signIn.cancel())
  handle('setup:sign-in-code', (p) => {
    if (typeof p?.code === 'string' && p.code.trim()) signIn.sendCode(p.code.trim())
  })
  return signIn
}
