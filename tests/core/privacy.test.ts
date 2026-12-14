import { describe, expect, it } from 'vitest'
import { AI_USES, JOB_USE, claudeHome, privacyRoute, tildePath } from '../../src/core/app/privacy'
import type { ProviderView } from '../../src/core/ai/providers'

const view = (address: string | null): ProviderView => ({
  address,
  models: { quick: '', standard: '', careful: '' },
  defaults: { quick: '', standard: '', careful: '' },
  key: null,
  missing: []
})

describe('privacy', () => {
  it('every AI job is on the privacy page', () => {
    expect(JOB_USE.cue).toBe('graph')
    expect(JOB_USE.lesson).toBe('lessons')
    expect(JOB_USE.graph).toBe('after_lesson')
    expect(JOB_USE['paper-mark']).toBe('papers')
    expect(JOB_USE['subject-draft']).toBe('setup')
    for (const use of Object.values(JOB_USE)) expect(AI_USES).toContain(use)
    for (const use of AI_USES) expect(Object.values(JOB_USE)).toContain(use)
    expect(AI_USES).toEqual(['lessons', 'after_lesson', 'graph', 'papers', 'setup'])
  })

  it('names the route of each provider', () => {
    expect(privacyRoute('claude-sub', undefined)).toEqual({ kind: 'claude-login' })
    expect(privacyRoute('claude-key', undefined)).toEqual({ kind: 'claude-key' })
    expect(privacyRoute('chatgpt-sub', undefined)).toEqual({ kind: 'codex' })
    expect(privacyRoute('openai', view(null))).toEqual({ kind: 'service', host: 'api.openai.com' })
    expect(privacyRoute('local', view('http://localhost:11434/v1'))).toEqual({
      kind: 'this-mac',
      host: 'localhost:11434'
    })
    expect(privacyRoute('local', view('http://127.0.0.1:1234/v1'))).toEqual({
      kind: 'this-mac',
      host: '127.0.0.1:1234'
    })
    expect(privacyRoute('custom', view('http://192.168.1.5:8000/v1'))).toEqual({
      kind: 'service',
      host: '192.168.1.5:8000'
    })
    expect(privacyRoute('custom', view('  '))).toEqual({ kind: 'service', host: null })
    expect(privacyRoute('custom', view('not a url'))).toEqual({ kind: 'service', host: null })
  })

  it('finds Claude Code’s folder', () => {
    expect(claudeHome({ CLAUDE_CONFIG_DIR: '/x' }, '/Users/u', '/trial/claude')).toBe(
      '/trial/claude'
    )
    expect(claudeHome({ CLAUDE_CONFIG_DIR: '/abs/claude' }, '/Users/u', null)).toBe('/abs/claude')
    expect(claudeHome({ CLAUDE_CONFIG_DIR: 'rel/claude' }, '/Users/u', null)).toBe(
      '/Users/u/.claude'
    )
    expect(claudeHome({}, '/Users/u', null)).toBe('/Users/u/.claude')
  })

  it('shortens a path in the home folder', () => {
    expect(tildePath('/Users/u/Library/x', '/Users/u')).toBe('~/Library/x')
    expect(tildePath('/Users/u', '/Users/u')).toBe('~')
    expect(tildePath('/Users/uu/x', '/Users/u')).toBe('/Users/uu/x')
    expect(tildePath('/opt/x', '/Users/u')).toBe('/opt/x')
  })
})
