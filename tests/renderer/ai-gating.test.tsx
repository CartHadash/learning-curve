// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import App from '../../src/renderer/src/App'
import { clearDraft } from '../../src/renderer/src/components/new-chat-draft'
import type { AiView } from '../../src/core/ai/providers'
import { viewWith } from './ai-fixtures'
import type { TurnUpdate } from '../../src/shared/ipc'
import type { ClaudeStatus } from '../../src/core/types'

afterEach(cleanup)
beforeEach(clearDraft)

let ai: AiView
// What `claude:status` says; signed out by default.
let claudeStatus: ClaudeStatus
// How `ai:get` answers; by default with `ai`.
let aiGet: () => Promise<AiView>
let invoke: ReturnType<typeof vi.fn>
let listeners: Array<(u: TurnUpdate) => void>

beforeEach(() => {
  ai = viewWith('claude-sub')
  claudeStatus = { installed: true, loggedIn: false, expiresInDays: null }
  aiGet = async () => ai
  listeners = []
  invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'sessions:list':
        return []
      case 'sessions:colours':
        return {}
      case 'claude:status':
        return { status: claudeStatus, message: null }
      case 'ai:get':
        return aiGet()
      case 'inbox:list':
        return { items: [] }
      case 'lesson-options:defaults':
        return { model: 'sonnet', effort: 'high' }
      case 'claude:jobs':
        return []
      case 'deadlines:list':
        return []
      case 'review:status':
        return { count: 0, minutes: 0 }
      default:
        return undefined
    }
  })
  const on = vi.fn((event: string, cb: (u: TurnUpdate) => void) => {
    if (event === 'turn:update') listeners.push(cb)
    return () => {
      listeners = listeners.filter((l) => l !== cb)
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on }
})

const fire = (u: Omit<TurnUpdate, 'sessionId'>): void =>
  act(() => listeners.forEach((l) => l({ sessionId: '', ...u })))

const statusCalls = (): number => invoke.mock.calls.filter((c) => c[0] === 'claude:status').length

describe('what follows the Claude login', () => {
  it('shows the sign-in banner while Claude on his login teaches', async () => {
    render(<App />)
    expect(await screen.findByText(/Claude Code is signed out/)).toBeTruthy()
  })

  it('hides it when another AI teaches', async () => {
    ai = viewWith('openai')
    render(<App />)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('ai:get', undefined))
    await waitFor(() => expect(statusCalls()).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText(/Claude Code is signed out/)).toBeNull()
  })

  it('an AI change removes the banner and asks for the sign-in again', async () => {
    render(<App />)
    await screen.findByText(/Claude Code is signed out/)
    const before = statusCalls()
    ai = viewWith('openai')
    fire({ kind: 'ai', data: null })
    await waitFor(() => expect(screen.queryByText(/Claude Code is signed out/)).toBeNull())
    expect(statusCalls()).toBeGreaterThan(before)
  })

  it('shows no banner before it knows which AI teaches', async () => {
    aiGet = () => new Promise<AiView>(() => undefined)
    render(<App />)
    await waitFor(() => expect(statusCalls()).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText(/Claude Code is signed out/)).toBeNull()
  })

  it('a failed answer counts as Claude on his login', async () => {
    aiGet = async () => {
      throw new Error('No settings.')
    }
    render(<App />)
    expect(await screen.findByText(/Claude Code is signed out/)).toBeTruthy()
  })

  it('points to Settings as the way round a Claude sign-in', async () => {
    render(<App />)
    expect(await screen.findByText(/choose another AI model in Settings › AI model/)).toBeTruthy()
  })

  it('without Claude Code, says no AI is ready yet and where to connect one', async () => {
    // As after "Look around first" on a Mac that never had Claude.
    claudeStatus = { installed: false, loggedIn: false, expiresInDays: null }
    render(<App />)
    const banner = await screen.findByText(/No AI is ready to teach yet/)
    expect(banner.closest('[role="status"]')?.textContent).toBe(
      "No AI is ready to teach yet, so lessons can't start. Connect one in Settings › AI model: your Claude or ChatGPT subscription, an API key or a model on this Mac."
    )
    expect(screen.queryByText(/lessons on your Claude plan/)).toBeNull()
  })

  it('a Free plan says lessons cannot start and points to Settings', async () => {
    claudeStatus = { installed: true, loggedIn: true, plan: 'free', expiresInDays: null }
    render(<App />)
    expect(
      await screen.findByText(
        "This Claude account is on the Free plan, so lessons can't start. Move to Claude Pro or Max, or connect another AI in Settings › AI model."
      )
    ).toBeTruthy()
  })

  it('a Pro plan signed in needs no banner', async () => {
    claudeStatus = { installed: true, loggedIn: true, plan: 'pro', expiresInDays: null }
    render(<App />)
    await waitFor(() => expect(statusCalls()).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText(/Free plan|No AI is ready|signed out/)).toBeNull()
  })

  it('a choice not ready yet is named even when nothing else can teach', async () => {
    claudeStatus = { installed: false, loggedIn: false, expiresInDays: null }
    const view = viewWith('claude-sub')
    view.chosen = 'chatgpt-sub'
    view.providers['chatgpt-sub'].missing = ['connect']
    ai = view
    render(<App />)
    expect(
      await screen.findByText(/ChatGPT \(subscription\) isn't ready to teach yet.*connect ChatGPT/)
    ).toBeTruthy()
    expect(screen.queryByText(/Claude Code is not installed/)).toBeNull()
  })

  it('names the AI he chose, and its own fix, while that one is not ready yet', async () => {
    // He chose ChatGPT in setup but never connected it, so Claude is still the one in use.
    const view = viewWith('claude-sub')
    view.chosen = 'chatgpt-sub'
    view.providers['chatgpt-sub'].missing = ['connect']
    ai = view
    render(<App />)
    expect(
      await screen.findByText(/ChatGPT \(subscription\) isn't ready to teach yet.*connect ChatGPT/)
    ).toBeTruthy()
    expect(screen.queryByText(/Claude Code is signed out/)).toBeNull()
  })

  it('names an API-key provider the same way', async () => {
    const view = viewWith('claude-sub')
    view.chosen = 'openai'
    view.providers.openai.missing = ['key']
    ai = view
    render(<App />)
    expect(await screen.findByText(/OpenAI isn't ready to teach yet.*save an API key/)).toBeTruthy()
    expect(screen.queryByText(/claude auth login/)).toBeNull()
  })
})
