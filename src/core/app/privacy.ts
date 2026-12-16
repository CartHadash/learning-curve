/**
 * Settings › Guide › Your data and privacy: which AI job sends what, where the provider in use
 * sends it, and the folders the page names. Pure rules; the main process passes paths in.
 */
import type { JobKind } from '../processes/claude-processes'
import { CATALOGUE, type ProviderId } from '../ai/catalogue'
import type { ProviderView } from '../ai/providers'

/** The kinds of AI use the page lists, in its order. */
export type AiUse = 'lessons' | 'after_lesson' | 'graph' | 'papers' | 'setup'
export const AI_USES: readonly AiUse[] = ['lessons', 'after_lesson', 'graph', 'papers', 'setup']

/** Every AI job, under the line of the page that says what it sends. */
export const JOB_USE: Readonly<Record<JobKind, AiUse>> = {
  lesson: 'lessons',
  side: 'lessons',
  demo: 'lessons',
  compact: 'lessons',
  sheet: 'lessons',
  graph: 'after_lesson',
  tidy: 'graph',
  name: 'graph',
  cue: 'graph',
  'paper-import': 'papers',
  'paper-write': 'papers',
  'paper-mark': 'papers',
  'file-label': 'papers',
  'file-read': 'papers',
  setup: 'setup',
  'subject-draft': 'setup'
}

export type PrivacyRoute =
  | { kind: 'claude-login' }
  | { kind: 'claude-key' }
  | { kind: 'codex' }
  | { kind: 'this-mac'; host: string }
  | { kind: 'service'; host: string | null }

const THIS_MAC = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Where what the AI is sent goes, for the provider in use. */
export function privacyRoute(active: ProviderId, view: ProviderView | undefined): PrivacyRoute {
  if (active === 'claude-sub') return { kind: 'claude-login' }
  if (active === 'claude-key') return { kind: 'claude-key' }
  if (active === 'chatgpt-sub') return { kind: 'codex' }
  const address = view?.address?.trim() || CATALOGUE[active].address || ''
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return { kind: 'service', host: null }
  }
  if (!url.host) return { kind: 'service', host: null }
  return THIS_MAC.has(url.hostname)
    ? { kind: 'this-mac', host: url.host }
    : { kind: 'service', host: url.host }
}

/** Claude Code's own folder: the app's (Trial) one, else an absolute CLAUDE_CONFIG_DIR, else ~/.claude. */
export function claudeHome(
  base: Readonly<Record<string, string | undefined>>,
  home: string,
  configDir: string | null
): string {
  if (configDir) return configDir
  const env = base.CLAUDE_CONFIG_DIR
  if (env && env.startsWith('/')) return env
  return `${home}/.claude`
}

/** A path inside the home folder, written from ~. */
export function tildePath(path: string, home: string): string {
  if (path === home) return '~'
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}
