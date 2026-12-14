// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SummarySheet } from '../../src/renderer/src/lesson/SummarySheet'

afterEach(cleanup)

const stub = (existing: unknown): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) => {
    if (channel === 'sheet:get') return existing
    if (channel === 'sheet:make')
      return { markdown: '# NumPy & pandas\n\nKey ideas here.', createdAt: '' }
    if (channel === 'sheet:pdf') return '/x/sheet.pdf'
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

describe('SummarySheet', () => {
  it('makes a sheet only when he asks, then shows it', async () => {
    const invoke = stub(null)
    render(<SummarySheet sessionId="s1" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /make a summary sheet/i }))
    expect(await screen.findByText('Key ideas here.')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('sheet:make', { sessionId: 's1' })
  })

  it('shows a saved sheet straight away and saves it as a PDF', async () => {
    const invoke = stub({ markdown: 'Saved sheet text.', createdAt: '2026-12-02T10:00:00Z' })
    render(<SummarySheet sessionId="s1" onClose={vi.fn()} />)
    expect(await screen.findByText('Saved sheet text.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /save as pdf/i }))
    expect(invoke).toHaveBeenCalledWith('sheet:pdf', { sessionId: 's1' })
  })
})

describe('SummarySheet focus (review minor)', () => {
  it('a new onClose on re-render does not pull focus back to Close', async () => {
    stub({ markdown: 'Saved sheet text.', createdAt: '' })
    const { rerender } = render(<SummarySheet sessionId="s1" onClose={() => undefined} />)
    await screen.findByText('Saved sheet text.')
    const pdf = screen.getByRole('button', { name: /save as pdf/i })
    pdf.focus()
    rerender(<SummarySheet sessionId="s1" onClose={() => undefined} />)
    expect(document.activeElement).toBe(pdf)
  })
})
