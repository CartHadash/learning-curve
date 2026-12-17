// Pure rules for a Codex run: its environment, its locked-down config, and
// which MCP server names the app's own Codex folder (CODEX_HOME) already declares.
// No Node or Electron imports: callers pass the environment and home in.

export const MCP_TOKEN_VAR = 'LEARNING_CURVE_MCP_TOKEN'
export const FALLBACK_PATH = '/usr/bin:/bin:/usr/sbin:/sbin'

type Env = Readonly<Record<string, string | undefined>>

/** The app's own Codex folder: his personal ~/.codex never applies to a lesson. */
export function codexHome(userData: string): string {
  return `${userData}/codex`
}

/** Built from scratch: never copies anything else from `base` (no API keys). */
export function codexEnv(
  base: Env,
  home: string,
  userData: string,
  token?: string
): Record<string, string> {
  const env: Record<string, string> = {
    PATH: base.PATH || FALLBACK_PATH,
    HOME: home,
    CODEX_HOME: codexHome(userData)
  }
  if (token !== undefined) env[MCP_TOKEN_VAR] = token
  return env
}

/** Nested objects: the SDK flattens them into `--config` keys. */
function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v)
    Object.freeze(o)
  }
  return o
}

export const LOCKDOWN: Readonly<Record<string, unknown>> = deepFreeze({
  sandbox_mode: 'read-only',
  approval_policy: 'never',
  web_search: 'disabled',
  tools: { web_search: false },
  features: {
    shell_tool: false,
    // After posing a question GPT called `sleep` for 30 seconds to wait for the answer, so the
    // lesson looked stuck (2026-12-17); the feature is named beside shell_tool in the 0.174 binary.
    sleep_tool: false,
    view_image: false,
    apps: false,
    multi_agent: false,
    memories: false,
    hooks: false,
    // Keys confirmed in the bundled 0.174 binary (see the Task 4 report).
    multi_agent_v2: false,
    unified_exec: false,
    js_repl: false,
    code_mode: false,
    browser_use: false,
    computer_use: false,
    plugins: false,
    image_generation: false,
    in_app_browser: false,
    enable_mcp_apps: false
  },
  agents: { enabled: false },
  // Codex's own bundled skills (image generation, OpenAI docs, skill creator and installer) are
  // listed in every request otherwise: about 5,000 characters a turn the tutor never uses.
  // Confirmed against the 0.174 binary on 2026-12-17 by recording what it sends.
  skills: { bundled: { enabled: false } },
  project_doc_max_bytes: 0,
  notify: []
})

export const THREAD_LOCKDOWN = {
  sandboxMode: 'read-only',
  approvalPolicy: 'never',
  webSearchMode: 'disabled',
  skipGitRepoCheck: true
} as const

// ---------------------------------------------------------------------------
// A narrow reader for the names under `mcp_servers` in a TOML config.

interface Scan {
  code: string
  open: string | null
}

/** Strip a comment outside quotes and note a multi-line string left open. */
function scan(line: string): Scan {
  let out = ''
  let i = 0
  while (i < line.length) {
    const c = line[i]
    if (c === '#') break
    if (c === '"' || c === "'") {
      const triple = c.repeat(3)
      if (line.startsWith(triple, i)) {
        const end = line.indexOf(triple, i + 3)
        if (end === -1) return { code: out + triple, open: triple }
        out += line.slice(i, end + 3)
        i = end + 3
        continue
      }
      let j = i + 1
      while (j < line.length && line[j] !== c) j += c === '"' && line[j] === '\\' ? 2 : 1
      out += line.slice(i, j + 1)
      i = j + 1
      continue
    }
    out += c
    i += 1
  }
  return { code: out, open: null }
}

/** Split a dotted key into parts, honouring quotes and spaces around dots. */
function splitKey(key: string): string[] | null {
  const parts: string[] = []
  let i = 0
  const n = key.length
  for (;;) {
    while (i < n && (key[i] === ' ' || key[i] === '\t')) i += 1
    if (i >= n) return null
    let part: string
    const q = key[i]
    if (q === '"' || q === "'") {
      let j = i + 1
      while (j < n && key[j] !== q) j += q === '"' && key[j] === '\\' ? 2 : 1
      if (j >= n) return null
      part = key.slice(i + 1, j)
      i = j + 1
    } else {
      let j = i
      while (j < n && /[A-Za-z0-9_-]/.test(key[j])) j += 1
      if (j === i) return null
      part = key.slice(i, j)
      i = j
    }
    parts.push(part)
    while (i < n && (key[i] === ' ' || key[i] === '\t')) i += 1
    if (i >= n) return parts
    if (key[i] !== '.') return null
    i += 1
  }
}

/** Index of the first `=` outside quotes, or -1. */
function equalsAt(code: string): number {
  let quote: string | null = null
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i]
    if (quote) {
      if (c === '\\' && quote === '"') i += 1
      else if (c === quote) quote = null
    } else if (c === '"' || c === "'") quote = c
    else if (c === '=') return i
  }
  return -1
}

/** The top-level keys of a one-line inline table starting at `value[0] === '{'`. */
function inlineKeys(value: string): string[] {
  const names: string[] = []
  let depth = 0
  let quote: string | null = null
  let start = 1
  const take = (end: number): void => {
    const seg = value.slice(start, end)
    const eq = equalsAt(seg)
    const key = eq >= 0 ? splitKey(seg.slice(0, eq)) : null
    if (key) names.push(key[0])
  }
  for (let i = 0; i < value.length; i += 1) {
    const c = value[i]
    if (quote) {
      if (c === '\\' && quote === '"') i += 1
      else if (c === quote) quote = null
    } else if (c === '"' || c === "'") quote = c
    else if (c === '{' || c === '[') depth += 1
    else if (c === '}' || c === ']') {
      depth -= 1
      if (depth === 0) {
        take(i)
        return names
      }
    } else if (c === ',' && depth === 1) {
      take(i)
      start = i + 1
    }
  }
  return names
}

/** Names of the MCP servers a Codex config.toml declares. Never throws. */
export function mcpServerNames(toml: string): string[] {
  const names: string[] = []
  try {
    const note = (path: string[]): void => {
      if (path.length >= 2 && path[0] === 'mcp_servers' && !names.includes(path[1])) {
        names.push(path[1])
      }
    }
    let table: string[] = []
    let inside: string | null = null
    for (const raw of toml.split(/\r?\n/)) {
      if (inside) {
        if (raw.includes(inside)) inside = null
        continue
      }
      const { code, open } = scan(raw)
      inside = open
      const line = code.trim()
      if (!line) continue
      if (line.startsWith('[[')) {
        table = ['\0array']
        continue
      }
      if (line.startsWith('[')) {
        const end = line.lastIndexOf(']')
        const parts = end > 0 ? splitKey(line.slice(1, end)) : null
        table = parts ?? ['\0bad']
        note(table)
        continue
      }
      const eq = equalsAt(line)
      if (eq < 0) continue
      const key = splitKey(line.slice(0, eq))
      if (key) {
        const path = [...table, ...key]
        note(path)
        const value = line.slice(eq + 1).trim()
        if (path.length === 1 && path[0] === 'mcp_servers' && value.startsWith('{')) {
          for (const name of inlineKeys(value)) note(['mcp_servers', name])
        }
      }
    }
  } catch {
    // a config we can't read leaves the guard to stop other servers
  }
  return names
}

const BARE = /^[A-Za-z0-9_-]+$/

export function codexConfig(o: {
  instructions: string
  tools: { url: string } | null
  theirs: readonly string[]
}): { config: Record<string, unknown>; server: string | null } {
  const servers: Record<string, unknown> = {}
  for (const name of o.theirs) if (BARE.test(name)) servers[name] = { enabled: false }
  let server: string | null = null
  if (o.tools) {
    const taken = new Set(o.theirs)
    server = 'learning'
    for (let n = 1; taken.has(server); n += 1) {
      server = n === 1 ? 'learning_curve' : `learning_curve_${n}`
    }
    // Our tools carry no MCP annotations: "approve" pins them as approved, since under
    // approval_policy = never a tool that needed approval would be refused (key from 0.174's own
    // `codex mcp` config listing).
    servers[server] = {
      url: o.tools.url,
      bearer_token_env_var: MCP_TOKEN_VAR,
      default_tools_approval_mode: 'approve'
    }
  }
  const config: Record<string, unknown> = {
    ...structuredClone(LOCKDOWN),
    developer_instructions: o.instructions
  }
  if (Object.keys(servers).length > 0) config.mcp_servers = servers
  return { config, server }
}
