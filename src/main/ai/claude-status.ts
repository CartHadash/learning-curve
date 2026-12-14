import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

import type { ClaudeStatus } from '../../core/types'
import { claudeEnv } from '../engine/claude-path'
export { signInMessage } from '../../core/setup/sign-in'
export type { ClaudeStatus }

export type RunFn = (
  file: string,
  args: string[],
  env?: NodeJS.ProcessEnv
) => Promise<{ stdout: string }>

const execFileAsync = promisify(execFile)
const defaultRun: RunFn = async (file, args, env) => {
  try {
    const { stdout } = await execFileAsync(file, args, { timeout: 10_000, env })
    return { stdout: String(stdout) }
  } catch (err) {
    // `auth status` exits 1 when signed out but still prints its JSON; keep what it printed.
    const out = (err as { stdout?: unknown }).stdout
    if (typeof out === 'string' && out.trim()) return { stdout: out }
    throw err
  }
}

/** The last claude found, so a quick synchronous lookup (sign-in) also knows the login shell's. */
let lastFound: string | null = null

/**
 * The claude to run: the one installed on this Mac (Learning Curve no longer carries its own).
 * The usual install places first, then the login shell's PATH. Null when there is none.
 */
export async function locateClaude(
  deps: { find?: () => string | null; shell?: () => Promise<string | null> } = {}
): Promise<string | null> {
  const found = (deps.find ?? (() => findClaude()))() ?? (await (deps.shell ?? loginShellClaude)())
  lastFound = found
  return found
}

/**
 * The claude that signs in (first-run setup design §2): the installed one, which lessons run too,
 * so the login lands where they look for it.
 */
export function signInClaude(deps: { find?: () => string | null } = {}): string | null {
  const found = (deps.find ?? (() => findClaude()))()
  if (found) return found
  return deps.find ? null : lastFound && existsSync(lastFound) ? lastFound : null
}

/**
 * Finds `claude` in the usual install places. Apps opened from Finder don't inherit the
 * Terminal's PATH, so these are checked directly; locateClaude then asks the login shell.
 */
export function findClaude(
  opts: {
    home?: string
    exists?: (p: string) => boolean
  } = {}
): string | null {
  const home = opts.home ?? homedir()
  const exists = opts.exists ?? existsSync
  const candidates = [
    join(home, '.local', 'bin', 'claude'),
    join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude'
  ]
  return candidates.find((p) => exists(p)) ?? null
}

const SHELL_TIMEOUT_MS = 5_000

/**
 * Asks his login shell where `claude` is (`zsh -lc 'command -v claude'`), for an install the
 * usual places miss (npm, a version manager). Only an existing absolute path counts: an alias or
 * a function is not a program the app can start.
 */
export async function loginShellClaude(
  deps: {
    run?: (file: string, args: string[], timeoutMs: number) => Promise<{ stdout: string }>
    exists?: (p: string) => boolean
  } = {}
): Promise<string | null> {
  const run =
    deps.run ??
    (async (file: string, args: string[], timeout: number) => {
      const { stdout } = await execFileAsync(file, args, { timeout, env: claudeEnv(process.env) })
      return { stdout: String(stdout) }
    })
  const exists = deps.exists ?? existsSync
  try {
    const { stdout } = await run('/bin/zsh', ['-lc', 'command -v claude'], SHELL_TIMEOUT_MS)
    const path = stdout.trim().split('\n')[0]?.trim() ?? ''
    return isAbsolute(path) && exists(path) ? path : null
  } catch {
    return null
  }
}

/** The version number in `claude --version` ("2.1.319 (Claude Code)"), or null. */
export function parseClaudeVersion(stdout: string): string | null {
  return /^\s*(\d+\.\d+\.\d+)/.exec(stdout)?.[1] ?? null
}

/** Reads `claude auth status`. Any failure with no JSON reads as signed out rather than crashing the app. */
export async function claudeStatus(
  deps: {
    locate?: () => string | null | Promise<string | null>
    run?: RunFn
    now?: Date
    env?: NodeJS.ProcessEnv
    configDir?: string | null
  } = {}
): Promise<ClaudeStatus> {
  // The claude installed on this Mac, the one lessons run (the Trial too, with its own folder).
  const path = await (deps.locate ?? (() => locateClaude()))()
  if (!path) return { installed: false, loggedIn: false, expiresInDays: null }
  const run = deps.run ?? defaultRun
  const now = deps.now ?? new Date()
  const env = claudeEnv(deps.env ?? process.env, deps.configDir ?? null)
  let stdout: string
  try {
    stdout = (await run(path, ['auth', 'status'], env)).stdout
  } catch (err) {
    const out = (err as { stdout?: unknown }).stdout
    if (typeof out !== 'string') return { installed: true, loggedIn: false, expiresInDays: null }
    stdout = out
  }
  try {
    const j = JSON.parse(stdout) as {
      loggedIn?: boolean
      subscriptionType?: string
      email?: string
      loginExpiresAt?: string
    }
    const status: ClaudeStatus = {
      installed: true,
      loggedIn: j.loggedIn === true,
      expiresInDays: null
    }
    if (typeof j.subscriptionType === 'string') status.plan = j.subscriptionType
    if (typeof j.email === 'string') status.email = j.email
    if (typeof j.loginExpiresAt === 'string') {
      const ms = Date.parse(j.loginExpiresAt) - now.getTime()
      if (!Number.isNaN(ms)) status.expiresInDays = Math.floor(ms / 86_400_000)
    }
    return withVersion(status)
  } catch {
    return withVersion({ installed: true, loggedIn: false, expiresInDays: null })
  }

  /** Adds the version `claude --version` reports (no model call), when it answers. */
  async function withVersion(status: ClaudeStatus): Promise<ClaudeStatus> {
    try {
      const version = parseClaudeVersion((await run(path!, ['--version'], env)).stdout)
      if (version) status.version = version
    } catch {
      // The version is a nicety: a status without it is still right.
    }
    return status
  }
}
