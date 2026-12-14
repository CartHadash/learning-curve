// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from '../../src/renderer/src/App'

// Made-up data only.
const rerun = { id: 'setup-2', kind: 'setup', title: 'Getting to know you' }
let invoke: ReturnType<typeof vi.fn>
let fail: boolean

beforeEach(() => {
  fail = false
  invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'setup:status':
        return { show: false, sessionId: null }
      case 'setup:rerun':
        if (fail) throw new Error("Error invoking remote method 'setup:rerun': Error: Busy.")
        return rerun
      case 'sessions:list':
        return []
      case 'lesson-options:defaults':
        return { model: 'sonnet', effort: 'high' }
      case 'settings:get-language':
        return 'en'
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

/** Opens Settings, which starts on General. */
const openGeneral = async (): Promise<void> => {
  render(<App />)
  await settle()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  })
  await settle()
}

describe('Run setup again', () => {
  it('Settings › General runs setup again and opens its conversation', async () => {
    await openGeneral()
    expect(screen.getByRole('group', { name: 'Run setup again' })).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    })
    await settle()
    expect(invoke).toHaveBeenCalledWith('setup:rerun', undefined)
    // Straight to the conversation: no welcome page, and no second ask for a turn.
    expect(document.querySelector('.setup-conversation')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    expect(invoke).not.toHaveBeenCalledWith('setup:begin', expect.anything())
    expect(document.querySelector('aside.rail')).toBeNull()

    // Leaving it (Skip for now) brings back the app.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    })
    await settle()
    expect(invoke).toHaveBeenCalledWith('setup:skip', undefined)
    expect(document.querySelector('aside.rail')).toBeTruthy()
  })

  it('a rerun that cannot start says so and stays in Settings', async () => {
    fail = true
    await openGeneral()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    })
    await settle()
    expect(screen.getByText('Busy.')).toBeTruthy()
    expect(document.querySelector('.setup-page')).toBeNull()
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(
      false
    )
  })
})
