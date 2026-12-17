/**
 * How Codex is signed in, read from the bundled program's `codex login status`. The text it
 * prints can name an API key (masked, but still his), so it is parsed here and only the answer
 * (ChatGPT, an API key, signed out, or no program) ever leaves this file: nothing is logged.
 */
import { execFile } from 'node:child_process'
import { parseCodexLogin, type CodexLogin } from '../../core/ai/codex-events'

export const STATUS_TIMEOUT_MS = 10_000

type Run = (file: string, args: string[], env: Record<string, string>) => Promise<string>

/** Runs the program and gives back stdout and stderr together; a failed run rejects with both. */
const execRun: Run = (file, args, env) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { env, timeout: STATUS_TIMEOUT_MS, maxBuffer: 64 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) reject(Object.assign(err, { stdout, stderr }))
        else resolve(`${stdout}\n${stderr}`)
      }
    )
  })

/** The program could not be started at all (not there, or not runnable). */
const NOT_STARTED = new Set(['ENOENT', 'EACCES'])

/** Whatever a failed run printed: Codex says "Not logged in" with a non-zero exit. */
function printed(e: unknown): string {
  if (!e || typeof e !== 'object') return ''
  const { stdout, stderr } = e as { stdout?: unknown; stderr?: unknown }
  return [stdout, stderr].map((s) => (typeof s === 'string' ? s : String(s ?? ''))).join('\n')
}

/** The look took longer than STATUS_TIMEOUT_MS: how Codex is signed in is not known. */
export class CodexStatusTimeout extends Error {
  constructor() {
    super('codex login status took too long')
    this.name = 'CodexStatusTimeout'
  }
}

/** Throws CodexStatusTimeout when the look took too long, which says nothing about the sign-in. */
export async function codexLoginStatus(d: {
  codex: () => string | null
  env: () => Record<string, string>
  run?: Run
}): Promise<CodexLogin> {
  const path = d.codex()
  if (!path) return 'missing'
  try {
    return parseCodexLogin(await (d.run ?? execRun)(path, ['login', 'status'], d.env()))
  } catch (e) {
    const { code, killed } = (e ?? {}) as { code?: unknown; killed?: unknown }
    if (typeof code === 'string' && NOT_STARTED.has(code)) return 'missing'
    // A look that took too long was killed (a slow Mac, a busy disk): that is no answer at all.
    if (killed === true) throw new CodexStatusTimeout()
    return parseCodexLogin(printed(e))
  }
}

/** The last answer, shared by Settings and every Codex run; a change is told once. */
export class CodexAuth {
  private known: CodexLogin | null = null

  constructor(
    private readonly d: {
      status: () => Promise<CodexLogin>
      onChange: (l: CodexLogin) => void
    }
  ) {}

  last(): CodexLogin | null {
    return this.known
  }

  /** For Settings: a look that took too long keeps the last answer (signed out when there is none). */
  async check(): Promise<CodexLogin> {
    return (await this.look()) ?? this.known ?? 'signed-out'
  }

  /**
   * For a run: null when the look took too long, so the run goes ahead and Codex itself reports
   * a sign-in problem if there is one, instead of a slow look reading as signed out.
   */
  async forRun(): Promise<CodexLogin | null> {
    return this.look()
  }

  private async look(): Promise<CodexLogin | null> {
    let now: CodexLogin
    try {
      now = await this.d.status()
    } catch (e) {
      if (e instanceof CodexStatusTimeout) return null
      throw e
    }
    if (now !== this.known) {
      this.known = now
      this.d.onChange(now)
    }
    return now
  }
}
