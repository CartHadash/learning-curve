// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { YourData } from '../../src/renderer/src/library/YourData'

afterEach(cleanup)

describe('YourData', () => {
  it('only starts fresh after the phrase is typed', async () => {
    const invoke = vi.fn(async (channel: string) =>
      channel === 'app:data-info'
        ? { dir: '/Users/x/Library/Application Support/Learning Curve', bytes: 126_000_000 }
        : undefined
    )
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<YourData />)
    expect(await screen.findByText(/126 MB/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh…' }))
    const go = screen.getByRole('button', { name: 'Erase and start fresh' }) as HTMLButtonElement
    expect(go.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Type start fresh/), {
      target: { value: 'start fresh' }
    })
    expect(go.disabled).toBe(false)
    fireEvent.click(go)
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('app:start-fresh', { confirm: 'start fresh' })
    )
  })

  it('an unreadable data size shows a sentence, and Start fresh is still there', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'app:data-info') throw new Error('EACCES')
      return undefined
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<YourData />)
    expect(await screen.findByText(/couldn.t measure your data/i)).toBeTruthy()
    expect(screen.getByRole('button', { name: /start fresh/i })).toBeTruthy()
  })

  it('imports a question history and lists the rows that did not match', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'app:data-info') return { dir: '/Users/x/LC', bytes: 1_000_000 }
      if (channel === 'pipeline:import-history')
        return {
          matched: 3,
          uses: 2,
          unmatched: [
            { row: 5, reason: 'no-file' },
            { row: 8, reason: 'no-question' }
          ]
        }
      return undefined
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<YourData />)
    fireEvent.click(await screen.findByRole('button', { name: 'Import…' }))
    expect(await screen.findByText(/3 rows matched questions in your files/)).toBeTruthy()
    const table = screen.getByRole('table', { name: 'Rows that didn’t match' })
    expect(table.textContent).toMatch(/5.*No file of yours has this name/)
    expect(table.textContent).toMatch(/8.*No single question on this page/)
  })
})
