// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectSettings } from '../../src/renderer/src/settings/ProjectSettings'

afterEach(cleanup)

function bridge(stored: boolean): ReturnType<typeof vi.fn> {
  let value = stored
  const invoke = vi.fn(async (channel: string, p?: { on: boolean }) => {
    if (channel === 'projects:suggest-code') return value
    if (channel === 'projects:set-suggest-code') return (value = p!.on)
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

describe('ProjectSettings', () => {
  it('shows the stored choice and saves a change', async () => {
    const invoke = bridge(false)
    render(<ProjectSettings />)
    const sw = await screen.findByRole('switch', { name: /Suggest projects for programming/ })
    expect((sw as HTMLInputElement).checked).toBe(false)
    fireEvent.click(sw)
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('projects:set-suggest-code', { on: true })
    )
    expect((sw as HTMLInputElement).checked).toBe(true)
  })
})
