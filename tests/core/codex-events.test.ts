import { describe, expect, it } from 'vitest'
import {
  codexUsage,
  forbidden,
  isLimitMessage,
  parseCodexLogin,
  type CodexEvent
} from '../../src/core/ai/codex-events'

describe('forbidden', () => {
  const phases = ['item.started', 'item.updated', 'item.completed'] as const
  const stopped = [
    'command_execution',
    'file_change',
    'web_search',
    'collab_tool_call',
    'image_generation',
    'dynamic_tool_call',
    'future_tool'
  ]
  for (const phase of phases) {
    it.each(stopped)(`stops %s on ${phase}`, (type) => {
      expect(forbidden({ type: phase, item: { type } }, 'learning')).toBe(type)
    })
    it(`lets harmless items through on ${phase}`, () => {
      for (const type of ['agent_message', 'reasoning', 'todo_list', 'error']) {
        expect(forbidden({ type: phase, item: { type } }, null)).toBeNull()
      }
    })
  }
  it('allows our own tool and stops another server', () => {
    const call = (server?: string): CodexEvent => ({
      type: 'item.updated',
      item: { type: 'mcp_tool_call', server }
    })
    expect(forbidden(call('learning'), 'learning')).toBeNull()
    expect(forbidden(call('notion'), 'learning')).toBe('mcp_tool_call')
    expect(forbidden(call('learning'), null)).toBe('mcp_tool_call')
    expect(forbidden(call(), 'learning')).toBe('mcp_tool_call')
  })
  it('ignores events that are not items', () => {
    expect(forbidden({ type: 'turn.completed' }, null)).toBeNull()
    expect(forbidden({ type: 'turn.started' }, null)).toBeNull()
  })
})

describe('codexUsage', () => {
  it('splits cached input out', () => {
    expect(codexUsage({ input_tokens: 100, cached_input_tokens: 10, output_tokens: 5 })).toEqual({
      input: 90,
      cacheRead: 10,
      cacheWrite: 0,
      output: 5
    })
    expect(codexUsage(undefined)).toEqual({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 })
  })
})

describe('isLimitMessage', () => {
  it('spots a usage limit', () => {
    expect(isLimitMessage("You've hit your usage limit. Try again in 3 hours.")).toBe(true)
    expect(isLimitMessage('Model not found')).toBe(false)
  })
})

describe('parseCodexLogin', () => {
  it('reads the sign-in kind', () => {
    expect(parseCodexLogin('Logged in using ChatGPT\n')).toBe('chatgpt')
    expect(parseCodexLogin('Logged in using an API key - sk-proj-***ABCD')).toBe('api-key')
    for (const s of ['Not logged in', '', 'Error: boom'])
      expect(parseCodexLogin(s)).toBe('signed-out')
  })
  it('reads the 0.174 API-key line', () => {
    expect(parseCodexLogin('API key configured - sk-proj-***ABCD')).toBe('api-key')
    expect(parseCodexLogin('API key configured (run codex login to use ChatGPT)')).toBe('api-key')
  })
  it('counts ChatGPT only from its own line', () => {
    expect(parseCodexLogin('Logged in using access token\nChatGPT account ID not available')).toBe(
      'signed-out'
    )
    expect(parseCodexLogin('warning: x\nLogged in using ChatGPT\n')).toBe('chatgpt')
  })
})
