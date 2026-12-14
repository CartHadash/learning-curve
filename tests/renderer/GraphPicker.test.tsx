// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GraphPicker } from '../../src/renderer/src/practice/GraphPicker'

afterEach(cleanup)

let invoke: ReturnType<typeof vi.fn>
beforeEach(() => {
  invoke = vi.fn(async () => ({
    items: Array.from({ length: 15 }, (_, i) => ({
      id: i + 1,
      text: `Idea ${i + 1} about planes`,
      createdAt: '',
      updatedAt: '',
      from: []
    })),
    total: 15
  }))
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

describe('GraphPicker', () => {
  it('caps the choice at twelve and searches', async () => {
    const onChange = vi.fn()
    const selected = Array.from({ length: 12 }, (_, i) => i + 1)
    render(<GraphPicker selected={selected} onChange={onChange} onClose={vi.fn()} />)
    const thirteenth = (await screen.findByRole('checkbox', {
      name: /idea 13 about/i
    })) as HTMLInputElement
    expect(thirteenth.disabled).toBe(true)
    expect(screen.getByText(/12 of 12/)).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'normal' } })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('graph:list', { offset: 0, query: 'normal' })
    )
  })

  it('finds ideas beyond the first 50 with Show more', async () => {
    const idea = (n: number): unknown => ({
      id: n,
      text: `Idea ${n} about lines`,
      createdAt: '',
      updatedAt: '',
      from: []
    })
    invoke.mockImplementation(async (_c: string, p: { offset: number }) => ({
      items: Array.from({ length: p.offset === 0 ? 50 : 10 }, (_, i) => idea(p.offset + i + 1)),
      total: 60
    }))
    render(<GraphPicker selected={[]} onChange={vi.fn()} onClose={vi.fn()} />)
    await screen.findByRole('checkbox', { name: /idea 50 about/i })
    expect(screen.queryByRole('checkbox', { name: /idea 55 about/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show more (10 left)' }))
    expect(await screen.findByRole('checkbox', { name: /idea 55 about/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /show more/i })).toBeNull()
  })
})
