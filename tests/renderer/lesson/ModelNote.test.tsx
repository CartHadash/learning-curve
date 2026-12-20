// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ModelNote } from '../../../src/renderer/src/lesson/ModelNote'
import { AiContext } from '../../../src/renderer/src/ai/AiContext'
import type { AiView, ProviderId } from '../../../src/core/ai/providers'
import { CATALOGUE } from '../../../src/core/ai/providers'

let plan: string | undefined
beforeEach(() => {
  plan = 'max'
  // This test environment has no real local storage: a made-up one stands in.
  const kept = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v)
    }
  })
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string) =>
      channel === 'claude:status'
        ? { status: { installed: true, loggedIn: true, plan }, message: null }
        : undefined
    )
  }
})
afterEach(cleanup)

/** A made-up view of the AI in use, with a standard model named. */
function view(active: ProviderId, standard = ''): AiView {
  const tiers = { quick: '', standard, careful: '' }
  const providers = Object.fromEntries(
    Object.keys(CATALOGUE).map((id) => [
      id,
      { address: null, models: tiers, defaults: tiers, key: null, missing: [] }
    ])
  )
  return { active, chosen: active, added: [active], keychain: true, providers } as unknown as AiView
}

function mount(
  active: ProviderId | null,
  model: 'haiku' | 'sonnet',
  id = 's1',
  standard = ''
): void {
  render(
    <AiContext.Provider value={active ? view(active, standard) : null}>
      <ModelNote sessionId={id} model={model} />
    </AiContext.Provider>
  )
}

describe('ModelNote', () => {
  it('says nothing on Sonnet', () => {
    mount('claude-sub', 'sonnet')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('on Claude Haiku names Sonnet and where to switch', async () => {
    mount('claude-sub', 'haiku')
    const note = await screen.findByRole('note')
    expect(note.textContent).toContain('You picked the lightest model.')
    expect(note.textContent).toContain(
      'Sonnet works better for projects; switch in the model menu.'
    )
  })

  it('on a provider names that provider’s own standard model', async () => {
    mount('deepseek', 'haiku', 's1', 'deepseek-chat')
    expect((await screen.findByRole('note')).textContent).toContain('deepseek-chat works better')
  })

  it('on a free Claude plan says it can stay', async () => {
    plan = 'free'
    mount('claude-sub', 'haiku')
    await waitFor(() =>
      expect(screen.getByRole('note').textContent).toContain(
        'On a free plan you can keep this one; it just slips more often.'
      )
    )
  })

  it('on a local model or ChatGPT points to Claude', async () => {
    mount('local', 'sonnet')
    expect((await screen.findByRole('note')).textContent).toContain(
      'Projects work best with Claude. You can switch in the model menu.'
    )
    cleanup()
    mount('chatgpt-sub', 'sonnet')
    expect((await screen.findByRole('note')).textContent).toContain(
      'Projects work best with Claude.'
    )
  })

  it('"Not now" hides it for this project only', async () => {
    mount('local', 'sonnet', 'one')
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('note')).toBeNull()
    cleanup()
    mount('local', 'sonnet', 'one')
    expect(screen.queryByRole('note')).toBeNull()
    cleanup()
    mount('local', 'sonnet', 'two')
    expect(await screen.findByRole('note')).toBeTruthy()
  })

  it('"Don’t show again" turns it off for every project', async () => {
    mount('local', 'sonnet', 'one')
    fireEvent.click(await screen.findByRole('button', { name: 'Don’t show again' }))
    expect(screen.queryByRole('note')).toBeNull()
    cleanup()
    mount('local', 'sonnet', 'two')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('treats an unknown AI view as Claude on its own login', () => {
    mount(null, 'sonnet')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('when the plan cannot be read, it still shows the plain lightest line', async () => {
    ;(window as unknown as { lc: { invoke: unknown } }).lc.invoke = vi.fn(async () => {
      throw new Error('no')
    })
    mount('claude-sub', 'haiku')
    expect((await screen.findByRole('note')).textContent).toContain('works better for projects')
  })
})
