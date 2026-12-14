/** The code editor's Run button (design 2026-12-02). */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import { isRunnable } from '../../core/code/languages'
import type { CodeRunner } from './code-runner'
import { tMain } from '../language/i18n'
import type { FeatureName } from '../../core/usage/events'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

const MAX_CODE = 100_000
const MAX_SETUP = 50_000

export function registerCodeHandlers(deps: {
  runner: CodeRunner
  /** Counts a feature for the usage report (never throws). */
  count?: (feature: FeatureName) => void
}): void {
  handle('code:run', (p) => {
    if (typeof p !== 'object' || p === null) throw new Error(tMain('main.data.code.nothing_to_run'))
    const { language, code, setup, tests, trace } = p as Record<string, unknown>
    // Only Python and SQL ever run: a Git answer is terminal commands, never run on his Mac.
    if (!isRunnable(language)) throw new Error(tMain('main.data.code.only_python_sql'))
    if (typeof code !== 'string' || code.length > MAX_CODE)
      throw new Error(tMain('main.data.code.too_long'))
    if (setup !== undefined && (typeof setup !== 'string' || setup.length > MAX_SETUP))
      throw new Error(tMain('main.data.code.setup_too_big'))
    const cleanTests = Array.isArray(tests)
      ? tests
          .filter(
            (t): t is { name: string; code: string } =>
              typeof t === 'object' &&
              t !== null &&
              typeof (t as { name?: unknown }).name === 'string' &&
              typeof (t as { code?: unknown }).code === 'string'
          )
          .slice(0, 10)
          .map((t) => ({ name: t.name.slice(0, 80), code: t.code.slice(0, 2000) }))
      : undefined
    // Trace tables follow plain variable names only (they are looked up in his code's frames).
    const cleanTrace = Array.isArray(trace)
      ? trace
          .filter((v): v is string => typeof v === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(v))
          .slice(0, 6)
      : undefined
    deps.count?.('code-check')
    return deps.runner.run({
      language: language as string,
      code,
      setup: setup as string | undefined,
      ...(cleanTests?.length ? { tests: cleanTests } : {}),
      ...(cleanTrace?.length ? { trace: cleanTrace } : {})
    })
  })
}
