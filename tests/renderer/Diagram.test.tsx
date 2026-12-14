// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'

const renderMermaid = vi.fn()
vi.mock('../../src/renderer/src/lesson/mermaid-render', () => ({
  renderMermaid: (...args: unknown[]) => renderMermaid(...args)
}))

import { MarkdownMath } from '../../src/renderer/src/lesson/MarkdownMath'

afterEach(() => {
  cleanup()
  renderMermaid.mockReset()
})

const md =
  'Here is the loop:\n\n```mermaid\ngraph LR\n  A[Model] --> B[Loss]\n```\n\nAnd `inline code` stays code.'

describe('Mermaid diagrams in teacher text', () => {
  it('draws a mermaid fence as a diagram, and leaves other code alone', async () => {
    renderMermaid.mockResolvedValue('<svg data-test="diagram"></svg>')
    render(<MarkdownMath markdown={md} />)
    const fig = await screen.findByRole('img', { name: /diagram/i })
    await waitFor(() => expect(fig.querySelector('svg[data-test="diagram"]')).toBeTruthy())
    expect(renderMermaid).toHaveBeenCalledWith(expect.stringContaining('A[Model] --> B[Loss]'))
    expect(screen.getByText('inline code').tagName).toBe('CODE')
  })

  it('shows the source and a short note when the diagram cannot be drawn', async () => {
    renderMermaid.mockRejectedValue(new Error('Parse error on line 2'))
    render(<MarkdownMath markdown={md} />)
    expect(await screen.findByText(/couldn.t be drawn/i)).toBeTruthy()
    expect(screen.getByText(/A\[Model\] --> B\[Loss\]/)).toBeTruthy()
  })
})

describe('Diagram: day and night', () => {
  it('redraws when macOS switches between light and dark', async () => {
    const listeners: Array<() => void> = []
    let dark = true
    window.matchMedia = vi.fn().mockImplementation((q: string) => ({
      get matches() {
        return q.includes('dark') ? dark : false
      },
      media: q,
      addEventListener: (_: string, cb: () => void) => listeners.push(cb),
      removeEventListener: vi.fn()
    })) as unknown as typeof window.matchMedia
    renderMermaid.mockResolvedValue('<svg></svg>')
    render(<MarkdownMath markdown={'```mermaid\ngraph LR\n A-->B\n```'} />)
    await waitFor(() => expect(renderMermaid).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('img', { name: /diagram/i }).dataset.look).toBe('night')

    dark = false
    act(() => listeners.forEach((cb) => cb()))
    await waitFor(() => expect(renderMermaid).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('img', { name: /diagram/i }).dataset.look).toBe('day')
  })
})
