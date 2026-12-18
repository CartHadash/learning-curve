// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SetupScreen } from '../../src/renderer/src/setup/SetupScreen'
import type { TurnUpdate } from '../../src/shared/ipc'
import type { AiView } from '../../src/core/ai/providers'
import { viewWith } from './ai-fixtures'

// Made-up data only.
const setupSession = { id: 'setup-1', kind: 'setup', title: 'Getting to know you' }
let invoke: ReturnType<typeof vi.fn>
let push: (u: TurnUpdate) => Promise<void>
let turnError: { code: string } | null
// What `ai:get` answers: undefined (the subscription) unless a test sets it.
let ai: AiView | undefined

beforeEach(() => {
  turnError = null
  ai = undefined
  invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'setup:begin':
        return setupSession
      case 'ai:get':
        return ai
      case 'setup:sign-in-check':
        return { step: 'signed-in', email: 'sam@example.com' }
      case 'sessions:get':
        return {
          session: setupSession,
          messages: [
            { id: 'm1', sessionId: 'setup-1', seq: 1, role: 'teacher', markdown: 'Done.' }
          ],
          checks: [],
          turn: turnError
            ? {
                sessionId: 'setup-1',
                status: 'error',
                error: 'Signed out.',
                errorCode: turnError.code,
                pendingCheckId: null
              }
            : { sessionId: 'setup-1', status: 'idle', pendingCheckId: null }
        }
      case 'profile:get':
        return {
          origin: 'setup',
          programmeKind: 'a-level',
          ib: false,
          subjects: [{ name: 'Chemistry', level: 'A2', subjectId: 'c', colour: '#2f7d4f' }],
          examDate: null,
          persona: null
        }
      default:
        return undefined
    }
  })
  const listeners: Array<(u: TurnUpdate) => void> = []
  push = async (u) => {
    await act(async () => listeners.forEach((l) => l(u)))
  }
  const on = vi.fn((event: string, cb: (u: TurnUpdate) => void) => {
    if (event === 'turn:update') listeners.push(cb)
    return () => {
      const at = listeners.indexOf(cb)
      if (at !== -1) listeners.splice(at, 1)
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on, pathFor: () => '' }
})
afterEach(cleanup)

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 40))
  })
}

describe('SetupScreen', () => {
  it('opening the app on an unfinished setup asks for no turn', async () => {
    render(<SetupScreen sessionId="setup-1" onDone={() => {}} />)
    await settle()
    expect(invoke).toHaveBeenCalledWith('setup:begin', { sessionId: 'setup-1' })
    expect(invoke).not.toHaveBeenCalledWith('setup:begin', expect.objectContaining({ retry: true }))
    expect(document.querySelector('.setup-conversation')).toBeTruthy()
  })

  it('Continue on the welcome page runs the conversation, asking for it to go on', async () => {
    render(<SetupScreen sessionId={null} onDone={() => {}} />)
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:begin', { retry: true })
    await settle()
    expect(document.querySelector('.setup-conversation')).toBeTruthy()
  })

  it('Look around first on the welcome page skips setup and opens the app', async () => {
    invoke.mockImplementation(async (channel: string) =>
      channel === 'setup:sign-in-check' ? { step: 'idle' } : undefined
    )
    const onDone = vi.fn()
    render(<SetupScreen sessionId={null} onDone={onDone} />)
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Look around first' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:skip', undefined)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a sign-in problem after the summary comes back to the same conversation and card', async () => {
    render(<SetupScreen sessionId="setup-1" onDone={() => {}} />)
    await settle()
    await push({ sessionId: 'setup-1', kind: 'setup-done', data: null })
    await settle()
    expect(screen.getByRole('button', { name: 'Start learning' })).toBeTruthy()

    // His correction's turn fails: signed out.
    turnError = { code: 'signed-out' }
    await push({ sessionId: 'setup-1', kind: 'state', data: null })
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check your sign-in' }))
    })
    await settle()
    turnError = null
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    await settle()
    expect(invoke).toHaveBeenCalledWith('setup:begin', { sessionId: 'setup-1', retry: true })
    expect(document.querySelector('[data-session-id="setup-1"]')).toBeTruthy()
    // The card is back without waiting for another finish.
    expect(screen.getByRole('button', { name: 'Start learning' })).toBeTruthy()
  })

  it('a refused key comes back to the welcome page with the AIs to choose from', async () => {
    ai = viewWith('openai')
    render(<SetupScreen sessionId="setup-1" onDone={() => {}} />)
    await settle()
    turnError = { code: 'key-refused' }
    await push({ sessionId: 'setup-1', kind: 'state', data: null })
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Change AI' }))
    })
    await settle()
    expect(document.querySelector('.setup-welcome')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Use this one OpenAI' })).toHaveProperty(
      'checked',
      true
    )
    // Back goes to the card that says which AI it will use, and Continue picks the setup up again.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('Learning Curve will use OpenAI.')).toBeTruthy()
    turnError = null
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:begin', { sessionId: 'setup-1', retry: true })
  })
})
