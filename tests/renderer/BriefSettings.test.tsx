// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BriefSettings } from '../../src/renderer/src/today/BriefSettings'

afterEach(cleanup)

describe('BriefSettings', () => {
  it('switches the brief on and sends one now', async () => {
    const state = {
      on: false,
      time: '07:30',
      mac: true,
      telegram: true,
      lastSent: null,
      telegramLinked: true
    }
    const invoke = vi.fn(async (channel: string, req?: Record<string, unknown>) => {
      if (channel === 'brief:get') return state
      if (channel === 'brief:set') return { ...state, ...req }
      if (channel === 'brief:send-now') return { sent: ['mac', 'telegram'], skipped: null }
      return undefined
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<BriefSettings />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Daily brief' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('brief:set', { on: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Send it now' }))
    expect(await screen.findByText(/Sent to your Mac and Telegram/)).toBeTruthy()
  })

  it('disables every setting while one is saving, and says when it was sent today', async () => {
    const sentAt = new Date()
    sentAt.setHours(7, 31, 0, 0)
    const state = {
      on: true,
      time: '07:30',
      mac: true,
      telegram: true,
      lastSent: null,
      lastSentAt: sentAt.toISOString(),
      telegramLinked: true
    }
    let finish: (v: unknown) => void = () => undefined
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'brief:get') return state
      if (channel === 'brief:set') return new Promise((r) => (finish = r))
      return undefined
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<BriefSettings />)
    expect(await screen.findByText('Sent today at 07:31.')).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: 'On this Mac' }))
    expect((screen.getByRole('switch', { name: 'In Telegram' }) as HTMLInputElement).disabled).toBe(
      true
    )
    expect((screen.getByRole('switch', { name: 'On this Mac' }) as HTMLInputElement).disabled).toBe(
      true
    )
    expect((screen.getByLabelText('Brief time') as HTMLInputElement).disabled).toBe(true)
    finish(state)
  })
})
