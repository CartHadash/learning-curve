import { describe, expect, it } from 'vitest'
import { appIdentity } from '../../src/main/app/identity'
import { isolatedEnv } from '../../src/main/engine/agent-sdk-backend'
import { claudeEnv } from '../../src/main/engine/claude-path'
import { claudeStatus } from '../../src/main/ai/claude-status'

const userData = (name: string): string => `/data/${name}`

describe('app identity', () => {
  it('the Trial has its own name, title and Claude folder', () => {
    expect(appIdentity(true, userData)).toEqual({
      name: 'Learning Curve Trial',
      title: 'Learning Curve Trial',
      claudeConfigDir: '/data/Learning Curve Trial/claude',
      trial: true
    })
  })

  it('his app has none of those', () => {
    expect(appIdentity(false, userData)).toEqual({
      name: 'Learning Curve',
      title: 'Learning Curve',
      claudeConfigDir: null,
      trial: false
    })
  })

  it("lessons, status and sign-in all get the Trial's Claude folder", async () => {
    const dir = appIdentity(true, userData).claudeConfigDir
    expect(isolatedEnv({ PATH: '/bin' }, '1.0.0', dir).CLAUDE_CONFIG_DIR).toBe(dir)
    expect(claudeEnv({ PATH: '/bin' }, dir).CLAUDE_CONFIG_DIR).toBe(dir) // sign-in's environment
    let seen: NodeJS.ProcessEnv | undefined
    await claudeStatus({
      locate: () => '/bin/claude',
      configDir: dir,
      env: { PATH: '/bin' },
      run: async (_p, _a, env) => {
        seen = env
        return { stdout: '{"loggedIn":false}' }
      }
    })
    expect(seen?.CLAUDE_CONFIG_DIR).toBe(dir)
    // his own app sets nothing, so Claude keeps using his usual login
    expect(isolatedEnv({ PATH: '/bin' }, '1.0.0', null).CLAUDE_CONFIG_DIR).toBeUndefined()
    expect(isolatedEnv({ PATH: '/bin' }, '1.0.0').CLAUDE_CONFIG_DIR).toBeUndefined()
  })
})
