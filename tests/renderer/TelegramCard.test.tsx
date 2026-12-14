// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TelegramCard } from '../../src/renderer/src/inbox/TelegramCard'

afterEach(cleanup)

const mount = (status: Record<string, unknown>): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) =>
    channel === 'telegram:status'
      ? {
          hasToken: false,
          botName: null,
          linked: false,
          chatName: null,
          candidate: null,
          error: null,
          ...status
        }
      : undefined
  )
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

describe('TelegramCard', () => {
  it('shows the steps without a token and sends the token', async () => {
    const invoke = mount({})
    render(<TelegramCard />)
    expect(await screen.findByText(/BotFather/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Bot token'), { target: { value: ' 123:abc ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save the token' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('telegram:set-token', { token: '123:abc' })
    )
  })

  it('offers to link a candidate and shows the linked chat with Unlink', async () => {
    const invoke = mount({
      hasToken: true,
      botName: 'lc_inbox_bot',
      candidate: { chatId: 1, name: 'Sam' }
    })
    render(<TelegramCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Link Sam' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('telegram:link', { chatId: 1 }))
    cleanup()
    const invoke2 = mount({
      hasToken: true,
      botName: 'lc_inbox_bot',
      linked: true,
      chatName: 'Sam'
    })
    render(<TelegramCard />)
    expect(await screen.findByText(/Linked to Sam/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Unlink' }))
    await waitFor(() => expect(invoke2).toHaveBeenCalledWith('telegram:unlink', undefined))
  })
})
