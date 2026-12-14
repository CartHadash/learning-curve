/**
 * Helpers for the programs the app starts. Claude Code is the one installed on his Mac
 * (ai/claude-status.ts finds it); Codex still ships inside the app, unpacked from app.asar so it can
 * run.
 */

export const unpackedPath = (p: string): string =>
  p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')

/**
 * The only variables a Claude Code child inherits from the app: where programs and his home are,
 * who he is, his language, the temp folder, and a proxy or extra certificates if his network
 * needs them. Everything else (other apps' keys and tokens, NODE_OPTIONS, ELECTRON_RUN_AS_NODE…)
 * stays behind.
 */
export const CLAUDE_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TMPDIR',
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'NO_PROXY',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS'
] as const

/**
 * The environment every Claude Code child runs in: the short list above, never
 * `ANTHROPIC_API_KEY`, plus `CLAUDE_CONFIG_DIR` when a separate login folder is wanted.
 */
export function claudeEnv(
  base: NodeJS.ProcessEnv = process.env,
  configDir: string | null = null
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of CLAUDE_ENV_KEYS) if (base[key] !== undefined) env[key] = base[key]
  if (configDir) env.CLAUDE_CONFIG_DIR = configDir
  return env
}
