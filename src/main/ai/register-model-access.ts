/**
 * Model access: his AI choice (Settings › AI model), the provider keys, the ChatGPT login through
 * Codex, and the one backend every model call goes through. Also answers 'usage:get' with his
 * plan's usage as the SDK last reported it.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'path'
import { app, ipcMain } from 'electron'
import { codexEnv, codexHome } from '../../core/ai/codex-config'
import { listedCodexModels } from '../../core/ai/codex-models'
import { recordUsage, weekPercentFor } from '../../core/usage/usage'
import type { SessionsRepo } from '../db/sessions-repo'
import type { UsageRepo } from '../db/usage-repo'
import { AgentSdkBackend } from '../engine/agent-sdk-backend'
import { CodexBackend } from '../engine/codex-backend'
import { bundledCodex, codexExecutable } from '../engine/codex-path'
import { inLanguage } from '../engine/language-backend'
import type { ModelBackend } from '../engine/model-backend'
import { OpenAiCompatibleBackend } from '../engine/openai-compatible-backend'
import { withUsageLog } from '../engine/usage-backend'
import type { LanguageState } from '../language/language'
import type { SettingsStore } from '../language/language-start'
import type { ProcessRegistry } from '../processes/process-registry'
import type { AppIdentity } from '../app/identity'
import type { TurnUpdate } from '../../shared/ipc'
import { AiSettings } from './ai-settings'
import { locateClaude } from './claude-status'
import { CodexAuth, codexLoginStatus } from './codex-login'
import { ProviderRouter } from './provider-router'
import { SecretBox, safeStorageCipher } from './secret-box'

export function registerModelAccess(deps: {
  repo: SessionsRepo
  usageRepo: UsageRepo
  settings: SettingsStore
  identity: AppIdentity
  registry: ProcessRegistry
  language: LanguageState
  /** Read only when called back, after startup has made the window updates. */
  emit: (u: TurnUpdate) => void
  /** Whether ChatGPT's Connect is mid-login (made after this, read only when called back). */
  chatgptBusy: () => boolean
}): {
  backend: ModelBackend
  ai: AiSettings
  auth: CodexAuth
  codexProgram: () => string | null
  codexLoginEnv: () => Record<string, string>
} {
  const { repo, usageRepo, settings: settingsStore, identity, registry, language } = deps
  const emit = (u: TurnUpdate): void => deps.emit(u)
  // His plan's usage as the SDK last reported it, per limit (small fixes 2026-12-03).
  let planUsage = repo.planUsage()
  // His AI choice (Settings › AI model) and the provider keys, kept encrypted with safeStorage.
  const secrets = new SecretBox({ settings: settingsStore, cipher: safeStorageCipher })
  // ChatGPT through Codex: the bundled program (never a `codex` on his PATH, in development too),
  // run with the app's own Codex folder, so his ~/.codex never applies. No look happens at start:
  // the first comes from Settings or a Codex run.
  const codexProgram = (): string | null => {
    try {
      const path = bundledCodex(app.isPackaged, (id) => require.resolve(id))
      return existsSync(path) ? path : null
    } catch {
      return null
    }
  }
  const codexLoginEnv = (): Record<string, string> => {
    const userData = app.getPath('userData')
    mkdirSync(codexHome(userData), { recursive: true, mode: 0o700 })
    return codexEnv(process.env, homedir(), userData)
  }
  // One answer for Settings and every run; a change settles the choice and tells the window.
  const auth = new CodexAuth({
    status: () => codexLoginStatus({ codex: codexProgram, env: codexLoginEnv }),
    onChange: (login) => {
      ai.settle()
      emit({ sessionId: '', kind: 'ai', data: null })
      // While Connect's login runs, its own states speak: a look saying "not yet" mid-login
      // must not replace the waiting line in Settings.
      if (!deps.chatgptBusy())
        emit({ sessionId: '', kind: 'chatgpt', data: { step: 'status', login } })
    }
  })
  const ai = new AiSettings({
    settings: settingsStore,
    secrets,
    connected: () => auth.last() === 'chatgpt',
    // The list Codex keeps for the sign-in; unreadable or missing reads as none.
    codexModels: () => {
      try {
        const file = join(codexHome(app.getPath('userData')), 'models_cache.json')
        return listedCodexModels(JSON.parse(readFileSync(file, 'utf8')))
      } catch {
        return []
      }
    }
  })
  // The plan's figure is only for Claude on his login: for another AI the ring hides.
  ipcMain.handle('usage:get', () => (ai.config().active === 'claude-sub' ? planUsage : null))
  // Every model call goes through this one backend: the router sends each run to the provider he
  // chose (Claude on his login by default), it writes in his language (Task 7), and each run is
  // logged as numbers only.
  const backend: ModelBackend = withUsageLog(
    inLanguage(
      new ProviderRouter({
        route: () => ai.route(),
        subscription: new AgentSdkBackend({
          cwd: app.getPath('userData'),
          appVersion: app.getVersion(),
          claudeConfigDir: identity.claudeConfigDir,
          claudePath: () => locateClaude(),
          registry,
          onRateLimit: (u) => {
            planUsage = recordUsage(planUsage, u)
            repo.setPlanUsage(planUsage)
          }
        }),
        // No onRateLimit: an API key has no plan usage to report.
        withKey: new AgentSdkBackend({
          cwd: app.getPath('userData'),
          appVersion: app.getVersion(),
          claudeConfigDir: identity.claudeConfigDir,
          claudePath: () => locateClaude(),
          registry,
          apiKey: () => secrets.get('claude-key')
        }),
        compatible: new OpenAiCompatibleBackend({ jobs: registry }),
        codex: new CodexBackend({
          status: () => auth.forRun(),
          codexPath: () => codexExecutable(app.isPackaged, (id) => require.resolve(id)),
          baseEnv: () => process.env,
          home: homedir,
          userData: () => app.getPath('userData'),
          readConfig: () => {
            try {
              return readFileSync(join(codexHome(app.getPath('userData')), 'config.toml'), 'utf8')
            } catch {
              return null
            }
          },
          jobs: registry
        }),
        secrets: () => secrets.all()
      }),
      () => language.get()
    ),
    {
      repo: usageRepo,
      // The weekly limit's last figure (null before a report, after its reset, or off his login).
      weekPercent: () => weekPercentFor(ai.config().active, planUsage, new Date()),
      now: () => Date.now()
    }
  )
  return { backend, ai, auth, codexProgram, codexLoginEnv }
}
