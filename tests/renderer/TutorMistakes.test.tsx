// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { YourData } from '../../src/renderer/src/library/YourData'
import type { SlipRow } from '../../src/core/slips/slips'

afterEach(cleanup)

// Made-up data only.
const SLIPS: SlipRow[] = [
  {
    id: 2,
    at: '2026-12-14T10:05:00.000Z',
    source: 'tutor',
    kind: 'tool-failure',
    what: 'The commands failed because T1 was never set.',
    fix: 'Set T1 first.',
    sessionId: 's1',
    stepId: 'n2',
    model: 'sonnet',
    provider: 'claude-sub',
    replyExcerpt: 'Run these commands.',
    messageId: null,
    lesson: 'Made-up shell lesson'
  },
  {
    id: 1,
    at: '2026-12-13T09:00:00.000Z',
    source: 'learner',
    kind: 'wrong',
    what: '',
    fix: null,
    sessionId: null,
    stepId: null,
    model: 'opus',
    provider: 'claude-sub',
    replyExcerpt: null,
    messageId: 'm1',
    lesson: null
  }
]

describe('Settings › Your data › Tutor mistakes', () => {
  it('lists them newest first, deletes one and copies all as Markdown', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'app:data-info') return { dir: '/Users/x/Library/LC', bytes: 1_000_000 }
      if (channel === 'slips:list') return SLIPS
      return undefined
    })
    const writeText = vi.fn(async () => undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<YourData />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show the list' }))
    const table = await screen.findByRole('table', { name: 'Tutor mistakes' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Made-up shell lesson')).toBeTruthy()
    expect(within(rows[0]).getByText(/T1 was never set/)).toBeTruthy()
    expect(within(rows[0]).getByText('Fix: Set T1 first.')).toBeTruthy()
    expect(within(rows[1]).getByText('Deleted lesson')).toBeTruthy()
    expect(within(rows[1]).getByText('No note')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy all as text' }))
    })
    const md = (writeText.mock.calls[0] as unknown as [string])[0]
    expect(md).toContain('# Tutor mistakes')
    expect(md.indexOf('T1 was never set')).toBeLessThan(md.indexOf('Deleted lesson'))
    expect(screen.getByRole('status').textContent).toBe('Copied.')

    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Delete this mistake' }))
    expect(invoke).toHaveBeenCalledWith('slips:delete', { id: 1 })
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2))

    fireEvent.click(screen.getByRole('button', { name: '← Your data' }))
    expect(await screen.findByRole('button', { name: 'Show the list' })).toBeTruthy()
  })

  it('says so when there are none', async () => {
    ;(window as unknown as { lc: unknown }).lc = {
      invoke: vi.fn(async (channel: string) =>
        channel === 'slips:list'
          ? []
          : channel === 'app:data-info'
            ? { dir: '/x', bytes: 1 }
            : undefined
      ),
      on: vi.fn(() => () => undefined)
    }
    render(<YourData />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show the list' }))
    expect(await screen.findByText('Nothing here yet.')).toBeTruthy()
  })
})
