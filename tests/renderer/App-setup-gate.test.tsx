// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from '../../src/renderer/src/App'

let status: { show: boolean; sessionId: string | null } | Error
let invoke: ReturnType<typeof vi.fn>
let trial: boolean

beforeEach(() => {
  status = { show: false, sessionId: null }
  trial = false
  invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'app:identity':
        return { trial }
      case 'setup:status':
        if (status instanceof Error) throw status
        return status
      case 'setup:sign-in-check':
        return { step: 'signed-in', email: 'sam@example.com' }
      case 'setup:begin':
        return { id: 'setup-1', kind: 'setup', title: 'Getting to know you' }
      case 'sessions:list':
        return []
      case 'lesson-options:defaults':
        return { model: 'sonnet', effort: 'high' }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})
afterEach(cleanup)

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

describe('the Trial mark', () => {
  it('shows on the welcome page and in the app of the Trial, so the two are never confused', async () => {
    trial = true
    status = { show: true, sessionId: null }
    render(<App />)
    await screen.findByRole('button', { name: 'Continue' })
    expect(await screen.findByText('Trial')).toBeTruthy()
    cleanup()
    status = { show: false, sessionId: null }
    render(<App />)
    await settle()
    expect(document.querySelector('aside.rail')).toBeTruthy()
    expect(await screen.findByText('Trial')).toBeTruthy()
  })

  it('never shows in his own app', async () => {
    render(<App />)
    await settle()
    expect(screen.queryByText('Trial')).toBeNull()
    status = { show: true, sessionId: null }
    cleanup()
    render(<App />)
    await screen.findByRole('button', { name: 'Continue' })
    expect(screen.queryByText('Trial')).toBeNull()
  })
})

describe('the setup gate', () => {
  it('the app shows setup instead of the start screen when setup is needed', async () => {
    status = { show: true, sessionId: null }
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeTruthy()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(document.querySelector('aside.rail')).toBeNull()
    expect(document.querySelector('.start-screen')).toBeNull()
    // Nothing of the normal app is asked for behind setup's back.
    expect(invoke).not.toHaveBeenCalledWith('sessions:list', undefined)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:begin', { retry: true })
    expect(document.querySelector('aside.rail')).toBeNull()
  })

  it('the app never shows setup for an existing install', async () => {
    render(<App />)
    await settle()
    expect(document.querySelector('aside.rail')).toBeTruthy()
    expect(document.querySelector('.setup-page')).toBeNull()
    expect(invoke).not.toHaveBeenCalledWith('setup:sign-in-check', undefined)
  })

  it('an unreadable status opens the normal app, never a stranded setup', async () => {
    status = new Error('no')
    render(<App />)
    await settle()
    expect(document.querySelector('aside.rail')).toBeTruthy()
    expect(document.querySelector('.setup-page')).toBeNull()
  })

  it('resumes an unfinished setup conversation without the welcome page', async () => {
    status = { show: true, sessionId: 'setup-1' }
    render(<App />)
    await settle()
    expect(invoke).toHaveBeenCalledWith('setup:begin', { sessionId: 'setup-1' })
    expect(document.querySelector('.setup-conversation')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
  })

  it('skipping from the conversation opens the normal app', async () => {
    status = { show: true, sessionId: 'setup-1' }
    render(<App />)
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:skip', undefined)
    await settle()
    expect(document.querySelector('aside.rail')).toBeTruthy()
  })
})
