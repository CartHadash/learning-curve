// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { AiChooser } from '../../src/renderer/src/ai/AiChooser'
import { makeI18n } from '../../src/shared/i18n'
import {
  LM_STUDIO_ADDRESS,
  tierDefaults,
  withAdded,
  type TierModels,
  type AiView,
  type ProviderId,
  type ProviderView
} from '../../src/core/ai/providers'
import type { ChatGptState } from '../../src/core/ai/codex-events'
import type { SignInState } from '../../src/core/setup/sign-in-plan'
import type { TurnUpdate } from '../../src/shared/ipc'
import { viewWith } from './ai-fixtures'

afterEach(cleanup)

// Made-up data only: fake keys, no real provider.
let view: AiView
let chatgpt: ChatGptState | undefined
let claudeLoggedIn: boolean
let claudeStatusNow: unknown
let updates: Array<(u: TurnUpdate) => void>
let signIn: Array<(s: SignInState) => void>
let invoke: ReturnType<typeof vi.fn>
let check: unknown

const withProvider = (v: AiView, id: ProviderId, p: Partial<ProviderView>): AiView => ({
  ...v,
  providers: { ...v.providers, [id]: { ...v.providers[id], ...p } }
})

beforeEach(() => {
  view = viewWith('claude-sub')
  chatgpt = { step: 'status', login: 'signed-out' }
  claudeLoggedIn = true
  claudeStatusNow = null
  updates = []
  signIn = []
  check = { ok: true, models: ['gpt-5-mini', 'gpt-6.2-sol'] }
  invoke = vi.fn(async (channel: string, payload: { provider: ProviderId; key?: string }) => {
    switch (channel) {
      case 'ai:get':
        return view
      case 'ai:choose':
        view = withProvider(
          { ...view, chosen: payload.provider },
          payload.provider,
          payload.provider === 'openai' ? { missing: ['key'] } : {}
        )
        return view
      case 'ai:add':
        view = { ...view, added: withAdded(view.added, payload.provider) }
        return view
      case 'ai:remove':
        view = { ...view, added: view.added.filter((p) => p !== payload.provider) }
        return view
      case 'ai:save-key':
        view = withProvider(view, payload.provider, {
          key: { saved: true, hint: 'x7Qa', unreadable: false },
          missing: []
        })
        return view
      case 'ai:set': {
        const { provider, address, models } = payload as {
          provider: ProviderId
          address?: string
          models?: Partial<TierModels>
        }
        if (address !== undefined) view = withProvider(view, provider, { address })
        if (models)
          view = withProvider(view, provider, {
            models: { ...view.providers[provider].models, ...models }
          })
        return view
      }
      case 'ai:check':
        return check
      case 'ai:remove-key':
        return view
      case 'chatgpt:status':
        return chatgpt
      case 'claude:status':
        return {
          status: claudeStatusNow
            ? claudeStatusNow
            : claudeLoggedIn
              ? { installed: true, loggedIn: true, plan: 'pro', expiresInDays: null }
              : { installed: true, loggedIn: false, plan: undefined, expiresInDays: null },
          message: null
        }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = {
    invoke,
    on: vi.fn((event: string, cb: never) => {
      if (event === 'turn:update') updates.push(cb)
      if (event === 'setup:sign-in') signIn.push(cb)
      return () => undefined
    })
  }
})

const fire = async (u: Omit<TurnUpdate, 'sessionId'>): Promise<void> => {
  await act(async () => {
    for (const cb of updates) cb({ sessionId: '', ...u })
  })
}

const SUB = 'Claude, with your Claude subscription'
const GPT = 'ChatGPT, with your ChatGPT subscription'
const INPUT = { selector: 'input' }

const card = (name: string): HTMLElement => screen.getByRole('article', { name }) as HTMLElement
const header = (name: string): HTMLElement => screen.getByRole('button', { name })
const radio = (name: string): HTMLInputElement =>
  screen.getByRole('radio', { name: `Use this one ${name}` }) as HTMLInputElement
const calls = (channel: string): unknown[][] => invoke.mock.calls.filter((c) => c[0] === channel)

describe('AiChooser: in use', () => {
  it('names the provider in use and what it costs', async () => {
    view = { ...viewWith('openai'), added: ['openai'] }
    render(<AiChooser />)
    const region = await screen.findByRole('region', { name: 'In use' })
    expect(within(region).getByText('OpenAI')).toBeTruthy()
    expect(within(region).getByText('Paid per token from your OpenAI account.')).toBeTruthy()
  })

  it('says the subscription is part of the plan', async () => {
    render(<AiChooser />)
    const region = await screen.findByRole('region', { name: 'In use' })
    expect(within(region).getByText(SUB)).toBeTruthy()
    expect(
      within(region).getByText('Part of your Claude subscription, within its usage limits.')
    ).toBeTruthy()
  })

  it('names Anthropic as who bills Claude with a key', async () => {
    view = { ...viewWith('claude-key'), added: ['claude-key'] }
    render(<AiChooser />)
    const region = await screen.findByRole('region', { name: 'In use' })
    expect(within(region).getByText('Paid per token from your Anthropic account.')).toBeTruthy()
  })

  it('says a model on this Mac is free', async () => {
    view = { ...viewWith('local'), added: ['local'] }
    render(<AiChooser />)
    const region = await screen.findByRole('region', { name: 'In use' })
    expect(within(region).getByText('Free, and nothing leaves this Mac.')).toBeTruthy()
  })
})

describe('AiChooser: subscriptions', () => {
  it("shows Claude's sign-in with its plan", async () => {
    render(<AiChooser claudeStatus />)
    expect(
      await within(await screen.findByRole('article', { name: SUB })).findByText(
        'Connected, Claude Pro'
      )
    ).toBeTruthy()
  })

  it('shows the version of the Claude Code it found', async () => {
    claudeStatusNow = {
      installed: true,
      loggedIn: true,
      plan: 'pro',
      expiresInDays: null,
      version: '2.1.319'
    }
    render(<AiChooser claudeStatus />)
    const claude = await screen.findByRole('article', { name: SUB })
    expect(await within(claude).findByText(/Claude Code 2\.1\.319/)).toBeTruthy()
  })

  it('without Claude Code it says how to install it, with Check again and no Connect', async () => {
    claudeStatusNow = { installed: false, loggedIn: false, expiresInDays: null }
    render(<AiChooser claudeStatus />)
    const claude = await screen.findByRole('article', { name: SUB })
    expect(
      await within(claude).findByText(/Claude Code is not installed on this Mac\./)
    ).toBeTruthy()
    expect(within(claude).getByText('curl -fsSL https://claude.ai/install.sh | bash')).toBeTruthy()
    expect(within(claude).queryByRole('button', { name: 'Connect' })).toBeNull()
    await act(async () => {
      fireEvent.click(within(claude).getByRole('button', { name: 'Check again' }))
    })
    expect(calls('claude:status').length).toBeGreaterThan(1)
  })

  it('Connect starts the Claude sign-in and waits for it', async () => {
    claudeLoggedIn = false
    render(<AiChooser claudeStatus />)
    const claude = await screen.findByRole('article', { name: SUB })
    expect(await within(claude).findByText(/Not signed in to Claude on this Mac\./)).toBeTruthy()
    expect(
      within(claude).getByText(/Press Connect and sign in with your Claude account/)
    ).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(claude).getByRole('button', { name: 'Connect' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:sign-in-start', undefined)
    await act(async () => {
      for (const cb of signIn) cb({ step: 'waiting', since: 1 })
    })
    expect(within(claude).getByText('Waiting for your browser…')).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(claude).getByRole('button', { name: 'Check again' }))
    })
    expect(calls('claude:status').length).toBeGreaterThan(1)
  })

  it('ChatGPT signed out: its line, and Connect starts the sign-in', async () => {
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    expect(
      await within(gpt).findByText(
        'Not connected yet. Press Connect and sign in with your ChatGPT account in the browser.'
      )
    ).toBeTruthy()
    expect(
      within(gpt).getByText(
        "Runs through OpenAI's Codex on your ChatGPT sign-in. Replies arrive whole rather than word by word."
      )
    ).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(gpt).getByRole('button', { name: 'Connect' }))
    })
    expect(invoke).toHaveBeenCalledWith('chatgpt:connect', undefined)
  })

  it('ChatGPT waiting: Cancel, and the sign-in page again', async () => {
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByRole('button', { name: 'Connect' })
    await fire({ kind: 'chatgpt', data: { step: 'waiting', since: 1, hasUrl: true } })
    expect(
      within(gpt).getByText('Waiting for you to sign in to ChatGPT in your browser…')
    ).toBeTruthy()
    expect(within(gpt).queryByRole('button', { name: 'Connect' })).toBeNull()
    fireEvent.click(within(gpt).getByRole('button', { name: 'Open the sign-in page again' }))
    expect(invoke).toHaveBeenCalledWith('chatgpt:open', undefined)
    fireEvent.click(within(gpt).getByRole('button', { name: 'Cancel' }))
    expect(invoke).toHaveBeenCalledWith('chatgpt:cancel', undefined)
  })

  it('ChatGPT waiting without an address offers no page to open', async () => {
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByRole('button', { name: 'Connect' })
    await fire({ kind: 'chatgpt', data: { step: 'waiting', since: 1, hasUrl: false } })
    expect(within(gpt).queryByRole('button', { name: 'Open the sign-in page again' })).toBeNull()
  })

  it('ChatGPT through an API key, connected, missing, timed out and closed', async () => {
    chatgpt = { step: 'status', login: 'api-key' }
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    expect(await within(gpt).findByText(/signed in with an API key/)).toBeTruthy()
    await fire({ kind: 'chatgpt', data: { step: 'status', login: 'chatgpt' } })
    expect(within(gpt).getByText('Connected')).toBeTruthy()
    expect(within(gpt).queryByRole('button', { name: 'Connect' })).toBeNull()
    await fire({ kind: 'chatgpt', data: { step: 'status', login: 'missing' } })
    expect(within(gpt).getByText(/Codex couldn't be started/)).toBeTruthy()
    await fire({
      kind: 'chatgpt',
      data: { step: 'failed', reason: 'timed-out', login: 'signed-out' }
    })
    expect(within(gpt).getByText(/The sign-in took too long/)).toBeTruthy()
    await fire({ kind: 'chatgpt', data: { step: 'failed', reason: 'exited', login: 'signed-out' } })
    expect(within(gpt).getByText(/The sign-in closed before it finished/)).toBeTruthy()
    await fire({
      kind: 'chatgpt',
      data: { step: 'failed', reason: 'cancelled', login: 'signed-out' }
    })
    expect(within(gpt).getByText(/Not connected yet/)).toBeTruthy()
    const before = calls('chatgpt:status').length
    await act(async () => {
      fireEvent.click(within(gpt).getByRole('button', { name: 'Check again' }))
    })
    expect(calls('chatgpt:status').length).toBe(before + 1)
  })

  it('ChatGPT Check again says when it is still not connected, and is busy while it asks', async () => {
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByRole('button', { name: 'Connect' })
    expect(within(gpt).queryByText(/Still not connected/)).toBeNull()
    // The check holds until it is let go, so the busy state can be seen.
    let answer: (s: ChatGptState) => void = () => undefined
    invoke.mockImplementationOnce(() => new Promise<ChatGptState>((resolve) => (answer = resolve)))
    fireEvent.click(within(gpt).getByRole('button', { name: 'Check again' }))
    const busy = within(gpt).getByRole('button', { name: 'Checking…' }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    expect(within(gpt).getByRole('status').getAttribute('aria-busy')).toBe('true')
    await act(async () => answer({ step: 'status', login: 'signed-out' }))
    const status = within(gpt).getByRole('status')
    expect(within(status).getByText(/Still not connected\. Press Connect/)).toBeTruthy()
    expect(status.getAttribute('aria-busy')).toBeNull()
    // A sign-in that moves on clears it.
    await fire({ kind: 'chatgpt', data: { step: 'waiting', since: 1, hasUrl: false } })
    expect(within(gpt).queryByText(/Still not connected/)).toBeNull()
  })

  it('ChatGPT Check again that finds it connected says nothing extra', async () => {
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByRole('button', { name: 'Connect' })
    chatgpt = { step: 'status', login: 'chatgpt' }
    await act(async () => {
      fireEvent.click(within(gpt).getByRole('button', { name: 'Check again' }))
    })
    expect(within(gpt).getByText('Connected')).toBeTruthy()
    expect(within(gpt).queryByText(/Still not connected/)).toBeNull()
  })

  it('Claude Check again without Claude Code says it is still not installed', async () => {
    claudeStatusNow = { installed: false, loggedIn: false, expiresInDays: null }
    render(<AiChooser claudeStatus />)
    const claude = await screen.findByRole('article', { name: SUB })
    await within(claude).findByText(/Claude Code is not installed on this Mac\./)
    await act(async () => {
      fireEvent.click(within(claude).getByRole('button', { name: 'Check again' }))
    })
    expect(within(claude).getByText(/Claude Code still isn’t installed/)).toBeTruthy()
  })

  it('copes with a ChatGPT status that answers nothing', async () => {
    chatgpt = undefined
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await new Promise((r) => setTimeout(r, 20))
    expect(within(gpt).getByText(/Runs through OpenAI's Codex/)).toBeTruthy()
  })

  it('leaves out an excluded subscription', async () => {
    render(<AiChooser exclude={['claude-sub']} />)
    expect(await screen.findByRole('article', { name: GPT })).toBeTruthy()
    expect(screen.queryByRole('article', { name: SUB })).toBeNull()
  })
})

describe('AiChooser: your providers', () => {
  it('a card per added provider, in order', async () => {
    view = { ...view, added: ['openai', 'local'] }
    render(<AiChooser />)
    await screen.findByRole('article', { name: 'OpenAI' })
    const list = screen.getByRole('region', { name: 'Your providers' })
    const names = within(list)
      .getAllByRole('article')
      .map((a) => a.getAttribute('aria-label') ?? a.querySelector('.ai-card-name')?.textContent)
    expect(names).toEqual(['OpenAI', 'A model on this Mac (Ollama or LM Studio)'])
  })

  it('none added: says how to add one', async () => {
    render(<AiChooser />)
    expect(
      await screen.findByText(
        "You haven't added a provider yet. Add one to learn with an API key or a model on this Mac."
      )
    ).toBeTruthy()
  })

  it('Add lists what is left, adds the pick and opens its card', async () => {
    view = { ...view, added: ['openai'] }
    render(<AiChooser />)
    const add = await screen.findByRole('button', { name: 'Add a provider' })
    await act(async () => {
      fireEvent.click(add)
    })
    const box = await screen.findByRole('combobox', { name: 'Search providers' })
    await waitFor(() => expect(document.activeElement).toBe(box))
    const list = screen.getByRole('listbox', { name: 'Add a provider' })
    expect(within(list).getByText('DeepSeek')).toBeTruthy()
    expect(within(list).getByText('DEEPSEEK_API_KEY')).toBeTruthy()
    expect(within(list).queryByText('OpenAI')).toBeNull()
    expect(within(list).queryByText(SUB)).toBeNull()
    expect(within(list).queryByText(GPT)).toBeNull()
    fireEvent.change(box, { target: { value: 'deep' } })
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter' })
    })
    expect(invoke).toHaveBeenCalledWith('ai:add', { provider: 'deepseek' })
    const head = await screen.findByRole('button', { name: 'DeepSeek' })
    expect(head.getAttribute('aria-expanded')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(head))
    expect(screen.queryByRole('combobox', { name: 'Search providers' })).toBeNull()
  })

  it('Esc closes the Add list and gives focus back to its button', async () => {
    render(<AiChooser />)
    const add = await screen.findByRole('button', { name: 'Add a provider' })
    await act(async () => {
      fireEvent.click(add)
    })
    await screen.findByRole('combobox', { name: 'Search providers' })
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    })
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: 'Search providers' })).toBeNull()
    )
    expect(document.activeElement).toBe(add)
  })

  it('one card open at a time, starting with the chosen one', async () => {
    view = { ...view, added: ['openai', 'local'], chosen: 'openai' }
    render(<AiChooser />)
    const openai = await screen.findByRole('button', { name: 'OpenAI' })
    const local = header('A model on this Mac (Ollama or LM Studio)')
    expect(openai.getAttribute('aria-expanded')).toBe('true')
    expect(local.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(local)
    expect(local.getAttribute('aria-expanded')).toBe('true')
    expect(openai.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(local)
    expect(local.getAttribute('aria-expanded')).toBe('false')
  })

  it('nothing open when the chosen one is a subscription', async () => {
    view = { ...view, added: ['openai'] }
    render(<AiChooser />)
    expect(
      (await screen.findByRole('button', { name: 'OpenAI' })).getAttribute('aria-expanded')
    ).toBe('false')
  })

  it('Use this one chooses, and says what is missing meanwhile', async () => {
    view = { ...view, added: ['openai'] }
    const onView = vi.fn()
    render(<AiChooser onView={onView} />)
    await screen.findByRole('article', { name: 'OpenAI' })
    expect(radio(SUB).checked).toBe(true)
    await act(async () => {
      fireEvent.click(radio('OpenAI'))
    })
    expect(invoke).toHaveBeenCalledWith('ai:choose', { provider: 'openai' })
    const missing = await screen.findByText('To start, save an API key.')
    expect(missing.closest('[role="status"]')).toBeTruthy()
    expect(screen.getByText('Until then, Claude (subscription) keeps teaching.')).toBeTruthy()
    expect(radio('OpenAI').checked).toBe(true)
    expect(onView).toHaveBeenLastCalledWith(expect.objectContaining({ chosen: 'openai' }))
  })

  it('while Claude stands in for a choice not ready yet, it asks for its status', async () => {
    view = { ...view, chosen: 'chatgpt-sub' }
    view = withProvider(view, 'chatgpt-sub', { missing: ['connect'] })
    render(<AiChooser exclude={['claude-sub']} />)
    expect(
      await screen.findByText('Until then, Claude (subscription) keeps teaching.')
    ).toBeTruthy()
    expect(screen.getByText(SUB)).toBeTruthy()
    expect(calls('claude:status').length).toBeGreaterThan(0)
  })

  it('says plainly that nothing can teach when Claude in use is not installed', async () => {
    claudeStatusNow = { installed: false, loggedIn: false, expiresInDays: null }
    view = { ...view, chosen: 'chatgpt-sub' }
    view = withProvider(view, 'chatgpt-sub', { missing: ['connect'] })
    render(<AiChooser exclude={['claude-sub']} />)
    const until = await screen.findByText(
      'Until then, no AI can teach, so lessons can’t start yet.'
    )
    expect(until.closest('[role="status"]')?.textContent).toBe(
      'To start, connect ChatGPT. Until then, no AI can teach, so lessons can’t start yet.'
    )
    expect(screen.getByText('No AI yet')).toBeTruthy()
    expect(screen.queryByText(SUB)).toBeNull()
    expect(screen.queryByText(/keeps teaching/)).toBeNull()
    expect(screen.queryByText(/Part of your Claude subscription/)).toBeNull()
  })

  it('the same when Claude is signed out or on the Free plan, until it is signed in', async () => {
    claudeStatusNow = { installed: true, loggedIn: false, expiresInDays: null }
    view = { ...view, chosen: 'openai' }
    view = withProvider(view, 'openai', { missing: ['key'] })
    render(<AiChooser />)
    await screen.findByText('Until then, no AI can teach, so lessons can’t start yet.')
    claudeStatusNow = { installed: true, loggedIn: true, plan: 'free', expiresInDays: null }
    await fire({ kind: 'claude', data: null })
    expect(
      screen.getByText('Until then, no AI can teach, so lessons can’t start yet.')
    ).toBeTruthy()
    claudeStatusNow = { installed: true, loggedIn: true, plan: 'pro', expiresInDays: null }
    await fire({ kind: 'claude', data: null })
    expect(
      await screen.findByText('Until then, Claude (subscription) keeps teaching.')
    ).toBeTruthy()
    expect(screen.queryByText('No AI yet')).toBeNull()
  })

  it('asks nothing about Claude when the chosen one is in use', async () => {
    render(<AiChooser />)
    await screen.findByText(SUB, { selector: '.ai-now-name' })
    await new Promise((r) => setTimeout(r, 20))
    expect(calls('claude:status')).toHaveLength(0)
  })

  it('says it in Russian', async () => {
    claudeStatusNow = { installed: false, loggedIn: false, expiresInDays: null }
    view = { ...view, chosen: 'chatgpt-sub' }
    view = withProvider(view, 'chatgpt-sub', { missing: ['connect'] })
    render(
      <I18nextProvider i18n={makeI18n('ru')}>
        <AiChooser exclude={['claude-sub']} />
      </I18nextProvider>
    )
    expect(
      await screen.findByText('А пока ни один ИИ не может учить, поэтому уроки начать нельзя.')
    ).toBeTruthy()
    expect(screen.getByText('Пока никакой')).toBeTruthy()
  })

  it('every radio is in one group', async () => {
    view = { ...view, added: ['openai', 'local'] }
    render(<AiChooser />)
    await screen.findByRole('article', { name: 'OpenAI' })
    const radios = screen.getAllByRole('radio') as HTMLInputElement[]
    expect(radios).toHaveLength(4)
    expect(new Set(radios.map((r) => r.name)).size).toBe(1)
  })

  it('saves a key, clears the field and never shows the key again', async () => {
    view = { ...view, added: ['openai'], chosen: 'openai' }
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    expect(within(header('OpenAI')).getByText('No key saved')).toBeTruthy()
    const secret = 'sk-test-abcdefghijx7Qa'
    const input = within(openai).getByLabelText('API key', INPUT) as HTMLInputElement
    expect(input.type).toBe('password')
    expect(input.getAttribute('autocomplete')).toBe('off')
    fireEvent.change(input, { target: { value: `  ${secret} ` } })
    await act(async () => {
      fireEvent.click(within(openai).getByRole('button', { name: 'Save' }))
    })
    expect(invoke).toHaveBeenCalledWith('ai:save-key', { provider: 'openai', key: secret })
    expect(await within(header('OpenAI')).findByText('Key saved · ends in x7Qa')).toBeTruthy()
    expect(input.value).toBe('')
    expect(document.body.innerHTML).not.toContain(secret)
    for (const el of document.querySelectorAll('input'))
      expect((el as HTMLInputElement).value).not.toContain(secret)
    fireEvent.click(within(openai).getByRole('button', { name: 'Remove key' }))
    expect(invoke).toHaveBeenCalledWith('ai:remove-key', { provider: 'openai' })
  })

  it('a saved key without a hint, and none for a provider that takes no key', async () => {
    view = withProvider({ ...view, added: ['openai', 'local'] }, 'openai', {
      key: { saved: true, hint: null, unreadable: false }
    })
    render(<AiChooser />)
    expect(
      await within(await screen.findByRole('button', { name: 'OpenAI' })).findByText('Key saved')
    ).toBeTruthy()
    const local = header('A model on this Mac (Ollama or LM Studio)')
    expect(within(local).queryByText(/key/i)).toBeNull()
  })

  it('a key that cannot be read says so in the header too', async () => {
    view = withProvider({ ...view, added: ['openai'], chosen: 'openai' }, 'openai', {
      key: { saved: true, hint: 'x7Qa', unreadable: true }
    })
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    expect(within(header('OpenAI')).getByText("Saved key can't be read")).toBeTruthy()
    expect(within(header('OpenAI')).queryByText('No key saved')).toBeNull()
    expect(within(header('OpenAI')).queryByText(/x7Qa/)).toBeNull()
    expect(
      within(openai).getByText(/The saved key can't be read on this Mac any more/)
    ).toBeTruthy()
  })

  it('shows a refused save as an alert and keeps what was typed', async () => {
    view = { ...view, added: ['openai'], chosen: 'openai' }
    const base = invoke.getMockImplementation() as (c: string, p: never) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, payload: never) =>
      channel === 'ai:save-key'
        ? Promise.reject(
            new Error("Error invoking remote method 'ai:save-key': Error: That key has spaces.")
          )
        : base(channel, payload)
    )
    render(<AiChooser />)
    const input = (await screen.findByLabelText('API key', INPUT)) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'a b' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    expect((await screen.findByRole('alert')).textContent).toBe('That key has spaces.')
    expect(input.value).toBe('a b')
    expect(input.disabled).toBe(false)
  })

  it('Get a key opens the key page; a model on this Mac has none', async () => {
    view = { ...view, added: ['openai', 'local'], chosen: 'openai' }
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    const getKey = within(openai).getByRole('button', { name: 'Get a key' })
    // Beside the key's controls, not in the description the key row is read with.
    expect(getKey.closest('.setting-desc')).toBeNull()
    expect(getKey.closest('.setting-control')).toBeTruthy()
    const row = within(openai).getByRole('group', { name: 'API key' })
    expect(
      document.getElementById(row.getAttribute('aria-describedby')!)?.textContent
    ).not.toContain('Get a key')
    fireEvent.click(getKey)
    expect(invoke).toHaveBeenCalledWith('ai:open-key-page', { provider: 'openai' })
    fireEvent.click(header('A model on this Mac (Ollama or LM Studio)'))
    const local = card('A model on this Mac (Ollama or LM Studio)')
    expect(within(local).queryByRole('button', { name: 'Get a key' })).toBeNull()
    expect(within(local).queryByLabelText('API key', INPUT)).toBeNull()
  })

  it('a model on this Mac: an address with two presets and its note', async () => {
    view = { ...view, added: ['local'], chosen: 'local' }
    render(<AiChooser />)
    const local = await screen.findByRole('article', {
      name: 'A model on this Mac (Ollama or LM Studio)'
    })
    expect(within(local).getByLabelText('Address', INPUT)).toBeTruthy()
    expect(
      within(local).getByText(/Start Ollama or LM Studio first, then press Refresh\./)
    ).toBeTruthy()
    fireEvent.click(within(local).getByRole('button', { name: 'LM Studio' }))
    expect(invoke).toHaveBeenCalledWith('ai:set', { provider: 'local', address: LM_STUDIO_ADDRESS })
  })

  it('Qwen: its address and the workspace note', async () => {
    view = { ...view, added: ['qwen'], chosen: 'qwen' }
    render(<AiChooser />)
    const qwen = await screen.findByRole('article', { name: 'Qwen (Alibaba Cloud)' })
    expect(within(qwen).getByLabelText('Address', INPUT)).toBeTruthy()
    expect(within(qwen).getByText(/Model Studio workspace may have its own address/)).toBeTruthy()
  })

  it('a fixed-address provider shows no address', async () => {
    view = { ...view, added: ['openai'], chosen: 'openai' }
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    expect(within(openai).queryByLabelText('Address', INPUT)).toBeNull()
  })

  it('Remove provider asks first when there is something to lose', async () => {
    view = withProvider({ ...view, added: ['openai'], chosen: 'openai' }, 'openai', {
      key: { saved: true, hint: 'x7Qa', unreadable: false }
    })
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    fireEvent.click(within(openai).getByRole('button', { name: 'Remove provider' }))
    expect(within(openai).getByText('Remove OpenAI and forget its key and models?')).toBeTruthy()
    fireEvent.click(within(openai).getByRole('button', { name: 'Keep' }))
    expect(calls('ai:remove')).toHaveLength(0)
    expect(within(openai).queryByText('Remove OpenAI and forget its key and models?')).toBeNull()
    fireEvent.click(within(openai).getByRole('button', { name: 'Remove provider' }))
    await act(async () => {
      fireEvent.click(within(openai).getByRole('button', { name: 'Remove' }))
    })
    expect(invoke).toHaveBeenCalledWith('ai:remove', { provider: 'openai' })
    await waitFor(() => expect(screen.queryByRole('article', { name: 'OpenAI' })).toBeNull())
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a provider' }))
    )
  })

  it('removes a provider with nothing filled in at once (his call 2026-12-06)', async () => {
    view = { ...view, added: ['openai'], chosen: 'openai' }
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    await act(async () => {
      fireEvent.click(within(openai).getByRole('button', { name: 'Remove provider' }))
    })
    expect(screen.queryByText('Remove OpenAI and forget its key and models?')).toBeNull()
    expect(invoke).toHaveBeenCalledWith('ai:remove', { provider: 'openai' })
    await waitFor(() => expect(screen.queryByRole('article', { name: 'OpenAI' })).toBeNull())
  })

  it('a local model at its preset address removes at once too', async () => {
    view = { ...view, added: ['local'], chosen: 'local' }
    render(<AiChooser />)
    const local = await screen.findByRole('article', { name: /Ollama|local/i })
    await act(async () => {
      fireEvent.click(within(local).getByRole('button', { name: 'Remove provider' }))
    })
    expect(invoke).toHaveBeenCalledWith('ai:remove', { provider: 'local' })
  })

  it('the provider in use cannot be removed', async () => {
    view = { ...viewWith('openai'), added: ['openai'] }
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    expect(within(header('OpenAI')).getByText('In use')).toBeTruthy()
    const remove = within(openai).getByRole('button', { name: 'Remove provider' })
    expect((remove as HTMLButtonElement).disabled).toBe(true)
    expect(
      within(openai).getByText('To remove this provider, choose another one to use first.')
    ).toBeTruthy()
  })

  it('loads the view again on an AI update', async () => {
    render(<AiChooser />)
    await screen.findByRole('region', { name: 'In use' })
    expect(calls('ai:get')).toHaveLength(1)
    await fire({ kind: 'ai', data: null })
    expect(calls('ai:get')).toHaveLength(2)
  })

  it('speaks Russian', async () => {
    render(
      <I18nextProvider i18n={makeI18n('ru')}>
        <AiChooser />
      </I18nextProvider>
    )
    expect(await screen.findByText('Основные варианты')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Добавить провайдера' })).toBeTruthy()
    expect(screen.getByRole('article', { name: 'Claude по Вашей подписке Claude' })).toBeTruthy()
  })
})

describe('AiChooser: model pickers', () => {
  const BLANK = { quick: '', standard: '', careful: '' }
  const KEY = { saved: true, hint: 'x7Qa', unreadable: false }

  /** One added provider, chosen (so its card is open), with nothing stored for its tiers. */
  const only = (id: ProviderId, p: Partial<ProviderView> = {}): AiView =>
    withProvider({ ...view, added: [id], chosen: id }, id, {
      models: BLANK,
      defaults: tierDefaults(id, {}),
      ...p
    })

  const tier = (scope: HTMLElement, name: string): HTMLElement =>
    within(within(scope).getByRole('group', { name })).getByRole('button')

  const pick = async (trigger: HTMLElement, name: string): Promise<void> => {
    await act(async () => {
      fireEvent.click(trigger)
    })
    const list = await screen.findByRole('listbox')
    await act(async () => {
      fireEvent.click(within(list).getByRole('option', { name }))
    })
  }

  it('an open card with a key asks for the models once and offers them to every tier', async () => {
    view = only('openai', { key: KEY })
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    expect(await within(openai).findByText('Connected: 2 models available.')).toBeTruthy()
    expect(calls('ai:check')).toEqual([['ai:check', { provider: 'openai' }]])
    expect(tier(openai, 'Quick').textContent).toContain('Default: gpt-5-mini')
    expect(tier(openai, 'Standard').textContent).toContain('Default: gpt-5')
    expect(tier(openai, 'Most careful').textContent).toContain('Default: gpt-5')
    await pick(tier(openai, 'Standard'), 'gpt-6.2-sol')
    expect(invoke).toHaveBeenCalledWith('ai:set', {
      provider: 'openai',
      models: { standard: 'gpt-6.2-sol' }
    })
    await waitFor(() => expect(tier(openai, 'Standard').textContent).toContain('gpt-6.2-sol'))
    await act(async () => {
      fireEvent.click(within(openai).getByRole('button', { name: 'Refresh' }))
    })
    expect(calls('ai:check')).toHaveLength(2)
  })

  it('says it is loading while the list is on its way', async () => {
    view = only('openai', { key: KEY })
    let answer: (v: unknown) => void = () => undefined
    const base = invoke.getMockImplementation() as (c: string, p: never) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, payload: never) =>
      channel === 'ai:check' ? new Promise((r) => (answer = r)) : base(channel, payload)
    )
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    const line = await within(openai).findByText('Loading the model list…')
    expect(line.closest('[role="status"]')).toBeTruthy()
    await act(async () => answer({ ok: true, models: ['m'] }))
    expect(within(openai).getByText('Connected: 1 model available.')).toBeTruthy()
  })

  it('a failed check shows its message, and a model id can still be typed', async () => {
    view = only('openai', { key: KEY })
    check = { ok: false, message: 'OpenAI refused the key.' }
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    expect((await within(openai).findByRole('alert')).textContent).toBe('OpenAI refused the key.')
    await pick(tier(openai, 'Quick'), 'Type a model id')
    const input = within(openai).getByRole('textbox', { name: 'Quick' })
    fireEvent.change(input, { target: { value: 'gpt-typed' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(invoke).toHaveBeenCalledWith('ai:set', {
      provider: 'openai',
      models: { quick: 'gpt-typed' }
    })
  })

  it('without a key it asks nothing and says to save the key', async () => {
    view = only('openai')
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    expect(within(openai).getByText("Save the key to see this provider's models.")).toBeTruthy()
    await new Promise((r) => setTimeout(r, 10))
    expect(calls('ai:check')).toHaveLength(0)
    expect(tier(openai, 'Standard')).toBeTruthy()
  })

  it('asks once the key is saved', async () => {
    view = only('openai')
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    fireEvent.change(within(openai).getByLabelText('API key', INPUT), {
      target: { value: 'sk-test-abcdefghijx7Qa' }
    })
    await act(async () => {
      fireEvent.click(within(openai).getByRole('button', { name: 'Save' }))
    })
    await waitFor(() => expect(calls('ai:check')).toHaveLength(1))
  })

  it('OpenRouter with nothing stored: Standard asks for a model, the others follow it', async () => {
    view = only('openrouter', { key: KEY })
    const { unmount } = render(<AiChooser />)
    let card = await screen.findByRole('article', { name: 'OpenRouter' })
    expect(tier(card, 'Standard').textContent).toContain('Choose a model')
    expect(tier(card, 'Quick').textContent).toContain('Same as Standard')
    expect(tier(card, 'Most careful').textContent).toContain('Same as Standard')
    unmount()
    view = only('openrouter', {
      key: KEY,
      models: { ...BLANK, standard: 'S' },
      defaults: tierDefaults('openrouter', { standard: 'S' })
    })
    render(<AiChooser />)
    card = await screen.findByRole('article', { name: 'OpenRouter' })
    expect(tier(card, 'Standard').textContent).toContain('S')
    expect(tier(card, 'Quick').textContent).toContain('Default: S')
  })

  it('a model on this Mac: one Refresh, which asks at the typed address', async () => {
    view = only('local')
    render(<AiChooser />)
    const local = await screen.findByRole('article', {
      name: 'A model on this Mac (Ollama or LM Studio)'
    })
    await waitFor(() => expect(calls('ai:check')).toHaveLength(1))
    expect(within(local).getAllByRole('button', { name: 'Refresh' })).toHaveLength(1)
    fireEvent.change(within(local).getByLabelText('Address', INPUT), {
      target: { value: ' http://localhost:9999/v1 ' }
    })
    await act(async () => {
      fireEvent.click(within(local).getByRole('button', { name: 'Refresh' }))
    })
    expect(calls('ai:check').at(-1)).toEqual([
      'ai:check',
      { provider: 'local', address: 'http://localhost:9999/v1' }
    ])
  })

  it('a changed saved address forgets the list', async () => {
    view = only('local')
    render(<AiChooser />)
    const local = await screen.findByRole('article', {
      name: 'A model on this Mac (Ollama or LM Studio)'
    })
    expect(await within(local).findByText('Connected: 2 models available.')).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(local).getByRole('button', { name: 'LM Studio' }))
    })
    await waitFor(() =>
      expect(within(local).queryByText('Connected: 2 models available.')).toBeNull()
    )
    await act(async () => {
      fireEvent.click(tier(local, 'Standard'))
    })
    const list = await screen.findByRole('listbox')
    expect(within(list).queryByRole('option', { name: 'gpt-5-mini' })).toBeNull()
  })

  it('a reply for the old address never fills the list after the address changes', async () => {
    view = only('local')
    const answers: Array<(v: unknown) => void> = []
    const base = invoke.getMockImplementation() as (c: string, p: never) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, payload: never) =>
      channel === 'ai:check' ? new Promise((r) => answers.push(r)) : base(channel, payload)
    )
    render(<AiChooser />)
    const local = await screen.findByRole('article', {
      name: 'A model on this Mac (Ollama or LM Studio)'
    })
    await waitFor(() => expect(answers).toHaveLength(1))
    await act(async () => {
      fireEvent.click(within(local).getByRole('button', { name: 'LM Studio' }))
    })
    await waitFor(() =>
      expect((within(local).getByLabelText('Address', INPUT) as HTMLInputElement).value).toBe(
        LM_STUDIO_ADDRESS
      )
    )
    expect(within(local).queryByText('Loading the model list…')).toBeNull()
    await act(async () => answers[0]({ ok: true, models: ['stale-model'] }))
    expect(within(local).queryByText(/Connected/)).toBeNull()
    await act(async () => {
      fireEvent.click(tier(local, 'Standard'))
    })
    const list = await screen.findByRole('listbox')
    expect(within(list).queryByRole('option', { name: 'stale-model' })).toBeNull()
  })

  it('Refresh right after typing an address keeps its answer once that address is saved', async () => {
    view = only('local')
    const answers: Array<(v: unknown) => void> = []
    const base = invoke.getMockImplementation() as (c: string, p: never) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, payload: never) =>
      channel === 'ai:check' ? new Promise((r) => answers.push(r)) : base(channel, payload)
    )
    render(<AiChooser />)
    const local = await screen.findByRole('article', {
      name: 'A model on this Mac (Ollama or LM Studio)'
    })
    await waitFor(() => expect(answers).toHaveLength(1))
    await act(async () => answers[0]({ ok: true, models: [] }))
    const input = within(local).getByLabelText('Address', INPUT)
    fireEvent.change(input, { target: { value: 'http://localhost:9999/v1/' } })
    await act(async () => {
      fireEvent.click(within(local).getByRole('button', { name: 'Refresh' }))
    })
    await act(async () => {
      fireEvent.blur(input)
    })
    expect(invoke).toHaveBeenCalledWith('ai:set', {
      provider: 'local',
      address: 'http://localhost:9999/v1/'
    })
    await act(async () => answers[1]({ ok: true, models: ['fresh-model'] }))
    expect(within(local).getByText('Connected: 1 model available.')).toBeTruthy()
  })

  it('ChatGPT connected: three tiers on the plan default, and its own model list asked for', async () => {
    chatgpt = { step: 'status', login: 'chatgpt' }
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByText('Connected')
    for (const name of ['Quick', 'Standard', 'Most careful'])
      expect(tier(gpt, name).textContent).toContain("Default: your plan's model")
    expect(
      within(gpt).getByText(
        'Pick the model each tier uses from the ones your plan offers. Left empty, Quick uses its fast model, and Standard and Most careful its first choice.'
      )
    ).toBeTruthy()
    expect(calls('ai:check')).toHaveLength(0)
    await waitFor(() => expect(calls('ai:chatgpt-models')).toHaveLength(1))
    await pick(tier(gpt, 'Most careful'), 'Type a model id')
    const input = within(gpt).getByRole('textbox', { name: 'Most careful' })
    fireEvent.change(input, { target: { value: 'gpt-plan' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(invoke).toHaveBeenCalledWith('ai:set', {
      provider: 'chatgpt-sub',
      models: { careful: 'gpt-plan' }
    })
  })

  it('ChatGPT with Standard stored: a blank Quick and Most careful say they use it', async () => {
    chatgpt = { step: 'status', login: 'chatgpt' }
    view = withProvider(view, 'chatgpt-sub', {
      models: { ...BLANK, standard: 'S' },
      defaults: tierDefaults('chatgpt-sub', { standard: 'S' })
    })
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByText('Connected')
    expect(tier(gpt, 'Quick').textContent).toContain('Default: S')
    expect(tier(gpt, 'Most careful').textContent).toContain('Default: S')
    expect(tier(gpt, 'Standard').textContent).toContain('S')
    expect(tier(gpt, 'Standard').textContent).not.toContain('Default')
  })

  it('a typed model id whose save fails stays in the field, with the failure shown', async () => {
    view = only('openai', { key: KEY })
    const base = invoke.getMockImplementation() as (c: string, p: never) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, payload: never) =>
      channel === 'ai:set'
        ? Promise.reject(
            new Error("Error invoking remote method 'ai:set': Error: That model id can't be used.")
          )
        : base(channel, payload)
    )
    render(<AiChooser />)
    const openai = await screen.findByRole('article', { name: 'OpenAI' })
    await within(openai).findByText('Connected: 2 models available.')
    await pick(tier(openai, 'Quick'), 'Type a model id')
    const input = within(openai).getByRole('textbox', { name: 'Quick' })
    fireEvent.change(input, { target: { value: 'gpt-typed' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect((await within(openai).findByRole('alert')).textContent).toBe(
      "That model id can't be used."
    )
    const again = within(openai).getByRole('textbox', { name: 'Quick' }) as HTMLInputElement
    expect(again.value).toBe('gpt-typed')
  })

  it('a typed ChatGPT model id whose save fails stays in the field', async () => {
    chatgpt = { step: 'status', login: 'chatgpt' }
    const base = invoke.getMockImplementation() as (c: string, p: never) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, payload: never) =>
      channel === 'ai:set'
        ? Promise.reject(new Error("Error invoking remote method 'ai:set': Error: Not saved."))
        : base(channel, payload)
    )
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByText('Connected')
    await pick(tier(gpt, 'Standard'), 'Type a model id')
    const input = within(gpt).getByRole('textbox', { name: 'Standard' })
    fireEvent.change(input, { target: { value: 'gpt-plan' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(await screen.findByText('Not saved.')).toBeTruthy()
    const again = within(gpt).getByRole('textbox', { name: 'Standard' }) as HTMLInputElement
    expect(again.value).toBe('gpt-plan')
  })

  it('Claude with a key asks for no model list', async () => {
    view = only('claude-key', { key: KEY })
    render(<AiChooser />)
    await screen.findByRole('article', { name: 'Claude, with an API key' })
    await new Promise((r) => setTimeout(r, 10))
    expect(calls('ai:check')).toHaveLength(0)
  })

  it('ChatGPT not connected: no tiers', async () => {
    render(<AiChooser />)
    const gpt = await screen.findByRole('article', { name: GPT })
    await within(gpt).findByRole('button', { name: 'Connect' })
    expect(within(gpt).queryByRole('group', { name: 'Quick' })).toBeNull()
  })

  it('speaks Russian in the pickers', async () => {
    view = only('openrouter', { key: KEY })
    render(
      <I18nextProvider i18n={makeI18n('ru')}>
        <AiChooser />
      </I18nextProvider>
    )
    const card = await screen.findByRole('article', { name: 'OpenRouter' })
    expect(tier(card, 'Стандартная').textContent).toContain('Выберите модель')
    expect(tier(card, 'Быстрая').textContent).toContain('Как стандартная')
    expect(within(card).getByRole('button', { name: 'Обновить' })).toBeTruthy()
  })
})

describe('AiChooser: Gemini beside the subscriptions', () => {
  const MAIN = 'Main choices'
  it('shows a Gemini card after Claude and ChatGPT, with its note', async () => {
    render(<AiChooser />)
    const main = await screen.findByRole('region', { name: MAIN })
    const names = within(main)
      .getAllByRole('article')
      .map((a) => a.querySelector('.ai-card-name')?.textContent)
    expect(names.at(-1)).toBe('Google Gemini')
    expect(
      within(main).getByText(/free key from Google AI Studio, not a Gemini or school subscription/)
    ).toBeTruthy()
  })

  it('Set up Gemini adds it and opens its key card in the same place', async () => {
    render(<AiChooser />)
    fireEvent.click(await screen.findByRole('button', { name: 'Set up Gemini' }))
    expect(invoke).toHaveBeenCalledWith('ai:add', { provider: 'gemini' })
    const head = await screen.findByRole('button', { name: 'Google Gemini' })
    expect(head.getAttribute('aria-expanded')).toBe('true')
    const main = screen.getByRole('region', { name: MAIN })
    expect(within(main).getByRole('button', { name: 'Google Gemini' })).toBe(head)
    expect(screen.queryByRole('button', { name: 'Set up Gemini' })).toBeNull()
  })

  it('names its models plainly, with no description', async () => {
    view = { ...view, added: ['gemini'], chosen: 'gemini' }
    render(<AiChooser />)
    const card = await screen.findByRole('article', { name: 'Google Gemini' })
    expect(within(card).getByText('Gemini Helium')).toBeTruthy()
    expect(within(card).getByText('Gemini 3.5 Flash-Lite')).toBeTruthy()
    expect(within(card).queryByText(/free, best for lessons/)).toBeNull()
  })

  it('an added Gemini sits beside the subscriptions, not under Your providers', async () => {
    view = { ...view, added: ['openai', 'gemini'] }
    render(<AiChooser />)
    await screen.findByRole('article', { name: 'OpenAI' })
    const own = screen.getByRole('region', { name: 'Your providers' })
    expect(within(own).queryByRole('button', { name: 'Google Gemini' })).toBeNull()
    const main = screen.getByRole('region', { name: MAIN })
    expect(within(main).getByRole('button', { name: 'Google Gemini' })).toBeTruthy()
  })

  it('Add a provider no longer lists Gemini', async () => {
    render(<AiChooser />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add a provider' }))
    const list = await screen.findByRole('listbox', { name: 'Add a provider' })
    expect(within(list).queryByText('Google Gemini')).toBeNull()
  })
})
