import { describe, expect, it } from 'vitest'
import {
  FALLBACK_PATH,
  LOCKDOWN,
  codexConfig,
  codexEnv,
  codexHome,
  mcpServerNames,
  THREAD_LOCKDOWN
} from '../../src/core/ai/codex-config'

describe('codexHome', () => {
  it("is the app's own folder, never his ~/.codex", () => {
    expect(codexHome('/Users/u/Library/Application Support/Learning Curve')).toBe(
      '/Users/u/Library/Application Support/Learning Curve/codex'
    )
  })
})

describe('codexEnv', () => {
  it('keeps only the allowlist, never a key', () => {
    const env = codexEnv(
      {
        PATH: '/p',
        CODEX_HOME: '/Users/u/.codex',
        OPENAI_API_KEY: 'sk-test-a',
        CODEX_API_KEY: 'sk-test-b',
        ANTHROPIC_API_KEY: 'x',
        HTTPS_PROXY: 'h'
      },
      '/Users/u',
      '/data',
      'tok'
    )
    expect(env).toEqual({
      PATH: '/p',
      HOME: '/Users/u',
      CODEX_HOME: '/data/codex',
      LEARNING_CURVE_MCP_TOKEN: 'tok'
    })
  })
  it('falls back for PATH', () => {
    expect(codexEnv({}, '/h', '/d').PATH).toBe(FALLBACK_PATH)
  })
  it('has three keys without a token', () => {
    expect(Object.keys(codexEnv({ PATH: '/p' }, '/h', '/d'))).toHaveLength(3)
  })
})

describe('LOCKDOWN', () => {
  it("turns off Codex's bundled skills, which it would list in every request", () => {
    expect(LOCKDOWN).toMatchObject({ skills: { bundled: { enabled: false } } })
  })

  it("turns off Codex's sleep tool, with which GPT waited 30 s for an answer after each question", () => {
    expect(LOCKDOWN).toMatchObject({ features: { sleep_tool: false } })
  })
})

describe('THREAD_LOCKDOWN', () => {
  it('is read-only with no approvals or web', () => {
    expect(THREAD_LOCKDOWN).toEqual({
      sandboxMode: 'read-only',
      approvalPolicy: 'never',
      webSearchMode: 'disabled',
      skipGitRepoCheck: true
    })
  })
})

describe('codexConfig', () => {
  it('disables his servers and adds ours', () => {
    const r = codexConfig({
      instructions: 'P',
      tools: { url: 'http://127.0.0.1:5/mcp' },
      theirs: ['notion', 'my server']
    })
    expect(r.config).toEqual({
      ...LOCKDOWN,
      developer_instructions: 'P',
      mcp_servers: {
        notion: { enabled: false },
        learning: {
          url: 'http://127.0.0.1:5/mcp',
          bearer_token_env_var: 'LEARNING_CURVE_MCP_TOKEN',
          // Under approval_policy = never, a tool that needed approval would be refused.
          default_tools_approval_mode: 'approve'
        }
      }
    })
    expect(r.server).toBe('learning')
  })
  it('picks a free name for ours', () => {
    const r = codexConfig({
      instructions: 'P',
      tools: { url: 'u' },
      theirs: ['learning', 'learning_curve']
    })
    expect(r.server).toBe('learning_curve_2')
    const servers = r.config.mcp_servers as Record<string, unknown>
    expect(servers.learning).toEqual({ enabled: false })
  })
  it('leaves mcp_servers out when empty', () => {
    const r = codexConfig({ instructions: 'P', tools: null, theirs: [] })
    expect('mcp_servers' in r.config).toBe(false)
    expect(r.server).toBeNull()
  })
})

describe('mcpServerNames', () => {
  it.each([
    ['[mcp_servers.notion]\nurl = "x"', ['notion']],
    ['[mcp_servers.fs.env]\nA = "1"', ['fs']],
    ['[ mcp_servers . "my server" ]', ['my server']],
    ["[mcp_servers.'lit name']", ['lit name']],
    ['[mcp_servers]\nlinear = { url = "https://x" }', ['linear']],
    ['mcp_servers.figma.url = "https://x"', ['figma']],
    ['# [mcp_servers.old]', []],
    ['[mcp_servers.a] # [mcp_servers.b]', ['a']],
    ['x = """\n[mcp_servers.fake]\n"""\n[mcp_servers.real]', ['real']],
    ["x = '''\n[mcp_servers.fake]\n'''", []],
    ['[profiles.x]\n[mcp_servers_extra.y]', []],
    ['[mcp_servers.a]\n[mcp_servers.a.env]\n[mcp_servers.a]', ['a']],
    ['[mcp_servers.b]\n[mcp_servers.a]', ['b', 'a']],
    ['', []],
    ['[[[', []]
  ])('reads %j', (toml, names) => {
    expect(mcpServerNames(toml)).toEqual(names)
  })
})

describe('LOCKDOWN extras', () => {
  it('switches off subagents and the newer tool features', () => {
    expect(LOCKDOWN.agents).toEqual({ enabled: false })
    expect(LOCKDOWN.features).toMatchObject({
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
    })
  })
  it('is not changed by a run mutating its config', () => {
    const first = codexConfig({ instructions: 'a', tools: null, theirs: [] }).config
    ;(first.features as Record<string, boolean>).shell_tool = true
    ;(first.notify as string[]).push('x')
    const second = codexConfig({ instructions: 'b', tools: null, theirs: [] }).config
    expect((second.features as Record<string, boolean>).shell_tool).toBe(false)
    expect(second.notify).toEqual([])
    expect((LOCKDOWN.features as Record<string, boolean>).shell_tool).toBe(false)
  })
})

describe('mcpServerNames, root inline table', () => {
  it('reads the names in mcp_servers = { ... }', () => {
    const toml =
      'mcp_servers = { notion = { command = "n", args = ["a", "b"] }, "my srv" = { url = "https://x" }, fs = {} }'
    expect(mcpServerNames(toml)).toEqual(['notion', 'my srv', 'fs'])
  })
  it('reads a dotted mcp_servers.x = { ... } line and keeps going', () => {
    expect(mcpServerNames('mcp_servers.a = { command = "x" }\n[mcp_servers.b]')).toEqual(['a', 'b'])
  })
  it('makes our server step aside for a learning written this way', () => {
    const theirs = mcpServerNames('mcp_servers = { learning = { command = "x" } }')
    expect(theirs).toEqual(['learning'])
    const r = codexConfig({ instructions: 'P', tools: { url: 'u' }, theirs })
    expect(r.server).toBe('learning_curve')
  })
})
