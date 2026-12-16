/** The code editor's Run button (design 2026-12-02). */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import { LANGUAGES, isRunnable, languageOf, type KitId } from '../../core/code/languages'
import type { KitStatus } from '../../core/code/kit-status'
import type { CodeRunner } from './code-runner'
import { isDownloadKit, type Toolchains } from './toolchains'
import { tMain } from '../language/i18n'
import type { FeatureName } from '../../core/usage/events'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

const MAX_CODE = 100_000
const MAX_SETUP = 50_000

/** Every kit a runnable language uses, in the registry's order. */
const KITS: KitId[] = [...new Set(LANGUAGES.flatMap((l) => (l.kit ? [l.kit] : [])))]
const isKit = (k: unknown): k is KitId => KITS.includes(k as KitId)

export function registerCodeHandlers(deps: {
  runner: CodeRunner
  /** The languages' tools (Settings' list, installs). */
  kits?: Toolchains
  /** Counts a feature for the usage report (never throws). */
  count?: (feature: FeatureName) => void
}): void {
  handle('code:run', (p) => {
    if (typeof p !== 'object' || p === null) throw new Error(tMain('main.data.code.nothing_to_run'))
    const { language, code, setup, tests, trace } = p as Record<string, unknown>
    // A Git answer is terminal commands, never run on his Mac.
    if (!isRunnable(language)) throw new Error(tMain('main.data.code.not_runnable'))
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

  const kits = deps.kits
  if (!kits) return
  const kitOf = (p: unknown): KitId => {
    const kit = (p as { kit?: unknown } | null)?.kit
    if (!isKit(kit)) throw new Error(tMain('main.data.code.not_runnable'))
    return kit
  }
  handle('code:kits', async () => {
    kits.refresh()
    return Promise.all(KITS.map((k) => kits.status(k)))
  })
  handle('code:kit', (p) => kits.status(kitOf(p)))
  handle('code:install', async (p): Promise<KitStatus> => {
    const kit = kitOf(p)
    if (kit === 'xcode') {
      // Apple's own window: opened only on his press, never by a run.
      await kits.openAppleInstaller()
      return kits.status(kit)
    }
    if (isDownloadKit(kit)) void kits.install(kit)
    return kits.status(kit)
  })
  handle('code:remove', async (p) => {
    const kit = kitOf(p)
    return isDownloadKit(kit) ? kits.remove(kit) : kits.status(kit)
  })
  handle('code:prepare', async (p) => {
    const language = (p as { language?: unknown } | null)?.language
    if (!isRunnable(language)) return null
    const kit = languageOf(language as string).kit
    if (!kit) return null
    // Only the downloads start by themselves; Apple's window waits for his press.
    if (isDownloadKit(kit) && !(await kits.locate(kit))) {
      // Rust needs Apple's linker too: no download that couldn't be used.
      if (kit !== 'rust' || (await kits.locate('xcode'))) void kits.install(kit)
    }
    return kits.status(kit)
  })
}
