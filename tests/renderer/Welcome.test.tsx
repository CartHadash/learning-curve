// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { makeI18n } from '../../src/shared/i18n'
import { Welcome } from '../../src/renderer/src/setup/Welcome'
import type { SignInState } from '../../src/core/setup/sign-in-plan'
import type { AiView, ProviderId } from '../../src/core/ai/providers'
import { viewWith } from './ai-fixtures'
import type { TurnUpdate } from '../../src/shared/ipc'

// Made-up data only.
const setupSession = { id: 'setup-1', kind: 'setup', title: 'Getting to know you' }
let checks: SignInState[]
let invoke: ReturnType<typeof vi.fn>
let push: (s: SignInState) => void
let onBegun: ReturnType<typeof vi.fn<(s: unknown) => void>>
let onDone: ReturnType<typeof vi.fn<() => void>>
// What `ai:get` answers: undefined, as from a main that doesn't know it, unless a test sets it.
let ai: AiView | undefined
let updates: Array<(u: TurnUpdate) => void>

beforeEach(() => {
  checks = [{ step: 'idle' }]
  push = () => undefined
  ai = undefined
  updates = []
  onBegun = vi.fn<(s: unknown) => void>()
  onDone = vi.fn<() => void>()
  invoke = vi.fn(async (channel: string, p: { language?: string; provider?: ProviderId }) => {
    switch (channel) {
      case 'setup:sign-in-check':
        return checks.length > 1 ? checks.shift() : checks[0]
      case 'setup:begin':
        return setupSession
      case 'settings:set-language':
        return p.language
      case 'ai:get':
        return ai
      case 'ai:choose':
        ai = viewWith((p as { provider: ProviderId }).provider)
        return ai
      default:
        return undefined
    }
  })
  const on = vi.fn((event: string, cb: (s: SignInState) => void) => {
    if (event === 'setup:sign-in') push = (s) => act(() => cb(s))
    if (event === 'turn:update') updates.push(cb as unknown as (u: TurnUpdate) => void)
    return () => undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on }
})
afterEach(cleanup)

const GPT = 'ChatGPT, with your ChatGPT subscription'

const show = (chooseAi?: boolean): void => {
  render(
    <I18nextProvider i18n={makeI18n('en')}>
      <Welcome onBegun={onBegun} onDone={onDone} chooseAi={chooseAi} />
    </I18nextProvider>
  )
}

describe('Welcome', () => {
  it('shows Continue when already signed in', async () => {
    checks = [{ step: 'signed-in', email: 'sam@example.com' }]
    show()
    expect(await screen.findByText('Signed in as sam@example.com')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sign in with Claude' })).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:begin', { retry: true })
    expect(onBegun).toHaveBeenCalledWith(setupSession)
  })

  it('Sign in waits for the browser and can be cancelled', async () => {
    show()
    const signIn = await screen.findByRole('button', { name: 'Sign in with Claude' })
    await act(async () => {
      fireEvent.click(signIn)
    })
    expect(screen.getByText('Opens your browser. You need Claude Pro or Max.')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('setup:sign-in-start', undefined)
    push({ step: 'waiting', since: 1 })
    expect(screen.getByText('Waiting for your browser…')).toBeTruthy()
    // The address shows only once the login has printed one.
    expect(screen.queryByRole('button', { name: /open this address/ })).toBeNull()
    push({ step: 'waiting', since: 1, url: 'https://claude.ai/oauth/x' })
    fireEvent.click(screen.getByRole('button', { name: /open this address/ }))
    expect(invoke).toHaveBeenCalledWith('setup:open', { which: 'sign-in' })
    // A code from the browser page goes to the login.
    const field = screen.getByLabelText('If your browser shows a code, paste it here')
    fireEvent.change(field, { target: { value: '  abc-123  ' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:sign-in-code', { code: 'abc-123' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(invoke).toHaveBeenCalledWith('setup:sign-in-cancel', undefined)
    push({ step: 'failed', reason: 'cancelled' })
    // Cancelling is his choice: back to the start, with no complaint.
    expect(screen.getByRole('button', { name: 'Sign in with Claude' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a Free plan is stopped with a way to check again', async () => {
    checks = [{ step: 'free-plan' }, { step: 'signed-in', email: null }]
    show()
    expect(await screen.findByText(/on the Free plan/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'See Claude’s plans' }))
    expect(invoke).toHaveBeenCalledWith('setup:open', { which: 'plans' })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    })
    expect(screen.getByText('Signed in to Claude')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy()
  })

  it('a Free plan Check again is busy while it asks, then says nothing changed', async () => {
    checks = [{ step: 'free-plan' }]
    show()
    await screen.findByText(/on the Free plan/)
    // The check holds until it is let go, so the busy state can be seen.
    let answer: (s: SignInState) => void = () => undefined
    invoke.mockImplementationOnce(() => new Promise<SignInState>((resolve) => (answer = resolve)))
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    const busy = screen.getByRole('button', { name: 'Checking…' }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    await act(async () => answer({ step: 'free-plan' }))
    expect(screen.getByRole('status').textContent).toBe(
      'Still on the Free plan. Once you’ve moved to Claude Pro or Max, press Check again.'
    )
    expect(screen.getByRole('button', { name: 'Check again' })).toHaveProperty('disabled', false)
    // A sign-in that moves on by itself clears it.
    push({ step: 'free-plan' })
    expect(screen.queryByText(/Still on the Free plan/)).toBeNull()
  })

  it('a timed-out sign-in can be tried again', async () => {
    show()
    const signIn = await screen.findByRole('button', { name: 'Sign in with Claude' })
    await act(async () => {
      fireEvent.click(signIn)
    })
    push({ step: 'waiting', since: 1 })
    push({ step: 'failed', reason: 'timed-out' })
    expect(screen.getByRole('alert').textContent).toMatch(/five minutes/)
    invoke.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(invoke).toHaveBeenCalledWith('setup:sign-in-start', undefined)
  })

  it('a sign-in that stopped by itself says so and can be tried again', async () => {
    show()
    await screen.findByRole('button', { name: 'Sign in with Claude' })
    push({ step: 'failed', reason: 'exited' })
    expect(screen.getByRole('alert').textContent).toMatch(/stopped before it finished/)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('a reloaded window picks up a login still waiting', async () => {
    checks = [{ step: 'waiting', since: 1, url: 'https://claude.ai/oauth/x' }]
    show()
    expect(await screen.findByText('Waiting for your browser…')).toBeTruthy()
    expect(screen.getByRole('button', { name: /open this address/ })).toBeTruthy()
  })

  it('says why Continue did not work', async () => {
    checks = [{ step: 'signed-in', email: 'sam@example.com' }]
    show()
    const next = await screen.findByRole('button', { name: 'Continue' })
    invoke.mockImplementationOnce(async () => {
      throw new Error("Error invoking remote method 'setup:begin': Error: The disk is full.")
    })
    await act(async () => {
      fireEvent.click(next)
    })
    expect(screen.getByRole('alert').textContent).toMatch(/The disk is full/)
    expect(onBegun).not.toHaveBeenCalled()
  })

  it('the language switch changes the page', async () => {
    show()
    await screen.findByRole('button', { name: 'Sign in with Claude' })
    expect(screen.getByRole('radio', { name: 'English' })).toHaveProperty('checked', true)
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: 'Русский' }))
    })
    expect(invoke).toHaveBeenCalledWith('settings:set-language', { language: 'ru' })
    expect(screen.getByRole('button', { name: 'Войти через Claude' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('ru')
  })
})

describe('Welcome: Look around first', () => {
  const look = (): HTMLElement | null => screen.queryByRole('button', { name: 'Look around first' })

  it('skips setup as Skip for now does, and opens the app', async () => {
    show()
    await screen.findByRole('button', { name: 'Sign in with Claude' })
    await act(async () => {
      fireEvent.click(look()!)
    })
    expect(invoke).toHaveBeenCalledWith('setup:skip', undefined)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(onBegun).not.toHaveBeenCalled()
  })

  it('is there wherever no AI can teach yet, and nowhere else', async () => {
    checks = [{ step: 'free-plan' }]
    ai = viewWith('claude-sub')
    show()
    await screen.findByText(/on the Free plan/)
    expect(look()).toBeTruthy()
    push({ step: 'failed', reason: 'timed-out' })
    expect(look()).toBeTruthy()
    // Waiting for the browser or signed in: there is a way on already.
    push({ step: 'waiting', since: 1 })
    expect(look()).toBeNull()
    push({ step: 'signed-in', email: null })
    expect(look()).toBeNull()
    push({ step: 'idle' })
    expect(look()).toBeTruthy()
    // On the AI chooser too, while Claude on his login still stands in.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Use another AI instead' }))
    })
    await screen.findByRole('radio', { name: `Use this one ${GPT}` })
    expect(look()).toBeTruthy()
  })

  it('is not offered once another AI is in use', async () => {
    ai = viewWith('openai')
    show()
    await screen.findByText('Learning Curve will use OpenAI.')
    expect(look()).toBeNull()
  })

  it('says why it did not work, and stays', async () => {
    show()
    await screen.findByRole('button', { name: 'Sign in with Claude' })
    invoke.mockImplementationOnce(async () => {
      throw new Error("Error invoking remote method 'setup:skip': Error: The disk is full.")
    })
    await act(async () => {
      fireEvent.click(look()!)
    })
    expect(screen.getByRole('alert').textContent).toMatch(/The disk is full/)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('speaks Russian', async () => {
    render(
      <I18nextProvider i18n={makeI18n('ru')}>
        <Welcome onBegun={onBegun} onDone={onDone} />
      </I18nextProvider>
    )
    expect(await screen.findByRole('button', { name: 'Сначала осмотреться' })).toBeTruthy()
  })
})

describe('Welcome: another AI', () => {
  const fire = (u: Omit<TurnUpdate, 'sessionId'>): Promise<void> =>
    act(async () => updates.forEach((cb) => cb({ sessionId: '', ...u })))

  it('says which AI it will use, and Continue begins setup', async () => {
    ai = viewWith('openai')
    show()
    expect(await screen.findByText('Learning Curve will use OpenAI.')).toBeTruthy()
    expect(
      screen.getByText('Next, it asks a few questions about what you’re learning.')
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sign in with Claude' })).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:begin', { retry: true })
    expect(onBegun).toHaveBeenCalledWith(setupSession)
  })

  it('Use Claude instead goes back to the subscription', async () => {
    ai = viewWith('openai')
    show()
    await screen.findByText('Learning Curve will use OpenAI.')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Use Claude instead' }))
    })
    expect(invoke).toHaveBeenCalledWith('ai:choose', { provider: 'claude-sub' })
    expect(await screen.findByRole('button', { name: 'Sign in with Claude' })).toBeTruthy()
  })

  it('offers the other AIs from the sign-in, and follows the one chosen', async () => {
    ai = viewWith('claude-sub')
    show()
    await screen.findByRole('button', { name: 'Sign in with Claude' })
    expect(
      screen.getByText(
        'Your ChatGPT subscription, an API key from OpenAI, Gemini and many others, or a model on this Mac.'
      )
    ).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Use another AI instead' }))
    })
    expect(await screen.findByRole('radio', { name: `Use this one ${GPT}` })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add a provider' })).toBeTruthy()
    expect(
      screen.queryByRole('radio', { name: 'Use this one Claude, with your Claude subscription' })
    ).toBeNull()
    ai = viewWith('gemini')
    await fire({ kind: 'ai', data: null })
    expect(await screen.findByText('Learning Curve will use Google Gemini.')).toBeTruthy()
  })

  it('Back to Claude sign-in brings the sign-in back', async () => {
    ai = viewWith('claude-sub')
    show()
    const other = await screen.findByRole('button', { name: 'Use another AI instead' })
    await act(async () => {
      fireEvent.click(other)
    })
    await screen.findByRole('radio', { name: `Use this one ${GPT}` })
    fireEvent.click(screen.getByRole('button', { name: 'Back to Claude sign-in' }))
    expect(screen.getByRole('button', { name: 'Sign in with Claude' })).toBeTruthy()
    expect(screen.queryByRole('radio', { name: `Use this one ${GPT}` })).toBeNull()
  })

  it('offers them after a Free plan or a failed sign-in, not while waiting', async () => {
    checks = [{ step: 'free-plan' }]
    show()
    await screen.findByText(/on the Free plan/)
    expect(screen.getByRole('button', { name: 'Use another AI instead' })).toBeTruthy()
    push({ step: 'failed', reason: 'exited' })
    expect(screen.getByRole('button', { name: 'Use another AI instead' })).toBeTruthy()
    push({ step: 'waiting', since: 1 })
    expect(screen.queryByRole('button', { name: 'Use another AI instead' })).toBeNull()
  })

  it('Change AI on the will-use card opens the chooser, and Back closes it', async () => {
    ai = viewWith('openai')
    show()
    await screen.findByText('Learning Curve will use OpenAI.')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Change AI' }))
    })
    expect(await screen.findByRole('radio', { name: 'Use this one OpenAI' })).toHaveProperty(
      'checked',
      true
    )
    expect(screen.queryByText('Learning Curve will use OpenAI.')).toBeNull()
    // Opening it is not choosing: the chooser's own look at the settings leaves it open.
    expect(screen.getByRole('radio', { name: `Use this one ${GPT}` })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back to Claude sign-in' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('Learning Curve will use OpenAI.')).toBeTruthy()
  })

  it('opens on the chooser when asked to, and a change of AI closes it', async () => {
    ai = viewWith('openai')
    show(true)
    expect(await screen.findByRole('radio', { name: 'Use this one OpenAI' })).toBeTruthy()
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByRole('radio', { name: 'Use this one OpenAI' })).toBeTruthy()
    ai = viewWith('gemini')
    await fire({ kind: 'ai', data: null })
    expect(await screen.findByText('Learning Curve will use Google Gemini.')).toBeTruthy()
    expect(screen.queryByRole('radio', { name: 'Use this one OpenAI' })).toBeNull()
  })
})
