import { describe, expect, it } from 'vitest'
import { isolatedEnv, ISOLATION } from '../../src/main/engine/agent-sdk-backend'
import { claudeEnv } from '../../src/main/engine/claude-path'

// Found 2026-11-18: without these, Claude Code loaded his ten claude.ai connectors into every
// lesson call (~340k cached tokens per call), which used up his Pro limit very fast.
describe('Agent SDK isolation', () => {
  it('loads no settings, no built-in tools, and only the MCP servers we pass in', () => {
    expect(ISOLATION).toMatchObject({ settingSources: [], tools: [], strictMcpConfig: true })
  })

  it('never passes an API key and switches off claude.ai connectors', () => {
    const env = isolatedEnv({ ANTHROPIC_API_KEY: 'sk-test', PATH: '/bin' }, '1.2.3')
    expect(env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(env.ENABLE_CLAUDEAI_MCP_SERVERS).toBe('false')
    expect(env.PATH).toBe('/bin')
    expect(env.CLAUDE_AGENT_SDK_CLIENT_APP).toBe('learning-curve/1.2.3')
  })

  it('starts from a short list of variables, never all of the app environment', () => {
    const base = {
      PATH: '/usr/bin:/bin',
      HOME: '/Users/sam',
      USER: 'sam',
      LANG: 'en_GB.UTF-8',
      TMPDIR: '/var/folders/x/T/',
      HTTPS_PROXY: 'http://proxy.example:8080',
      OPENAI_API_KEY: 'sk-test-openai',
      GITHUB_TOKEN: 'made-up-token',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_OPTIONS: '--require /tmp/x.js',
      CLAUDE_CONFIG_DIR: '/Users/sam/elsewhere'
    }
    const env = isolatedEnv(base, '1.2.3')
    expect(env).toEqual({
      PATH: '/usr/bin:/bin',
      HOME: '/Users/sam',
      USER: 'sam',
      LANG: 'en_GB.UTF-8',
      TMPDIR: '/var/folders/x/T/',
      HTTPS_PROXY: 'http://proxy.example:8080',
      CLAUDE_AGENT_SDK_CLIENT_APP: 'learning-curve/1.2.3',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false'
    })
    // The sign-in and status checks get the same short list.
    expect(claudeEnv(base)).toEqual({
      PATH: '/usr/bin:/bin',
      HOME: '/Users/sam',
      USER: 'sam',
      LANG: 'en_GB.UTF-8',
      TMPDIR: '/var/folders/x/T/',
      HTTPS_PROXY: 'http://proxy.example:8080'
    })
  })

  it('passes only the key typed into Settings, never the inherited one', () => {
    const base = { ANTHROPIC_API_KEY: 'sk-test-inherited', PATH: '/bin' }
    expect(isolatedEnv(base, '1', null, 'sk-test-typed').ANTHROPIC_API_KEY).toBe('sk-test-typed')
    expect(isolatedEnv(base, '1', null, null).ANTHROPIC_API_KEY).toBeUndefined()
  })
})

describe('tool sets', () => {
  it('a practice turn offers only practice tools', async () => {
    const { allowedTools } = await import('../../src/main/engine/agent-sdk-backend')
    const { PRACTICE_TOOLS, LESSON_TOOLS } = await import('../../src/core/engine/tool-schemas')
    const practice = allowedTools(PRACTICE_TOOLS)
    expect(practice.some((t) => t.endsWith('__pose_problem'))).toBe(true)
    expect(practice.some((t) => t.endsWith('__ask_check'))).toBe(false)
    const lesson = allowedTools(LESSON_TOOLS)
    expect(lesson.some((t) => t.endsWith('__pose_problem'))).toBe(false)
    expect(lesson.some((t) => t.endsWith('__ask_check'))).toBe(true)
  })
})
