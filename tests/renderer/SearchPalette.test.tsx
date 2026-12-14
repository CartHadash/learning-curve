// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SearchPalette } from '../../src/renderer/src/components/SearchPalette'

afterEach(cleanup)

// Made-up results.
const results = {
  lessons: [{ id: 's1', title: 'NumPy & pandas for ML', snippet: 'groupby with transform…' }],
  ideas: [{ id: 7, text: 'transform returns one value per row' }],
  files: [{ id: 3, name: 'pandas_groupby.ipynb', path: '/x/pandas_groupby.ipynb' }]
}
let queries: string[]
beforeEach(() => {
  queries = []
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string, req: { query: string }) => {
      if (channel !== 'search:all') return undefined
      queries.push(req.query)
      return results
    }),
    on: vi.fn(() => () => undefined)
  }
})

type Handlers = Record<'onClose' | 'onLesson' | 'onIdea' | 'onFile', ReturnType<typeof vi.fn>>
const open = (): Handlers => {
  const handlers = { onClose: vi.fn(), onLesson: vi.fn(), onIdea: vi.fn(), onFile: vi.fn() }
  render(<SearchPalette {...handlers} />)
  return handlers
}

describe('SearchPalette', () => {
  it('searches as he types and lists lessons, ideas and files', async () => {
    open()
    fireEvent.change(screen.getByRole('combobox', { name: /search/i }), {
      target: { value: 'transform' }
    })
    expect(await screen.findByText('NumPy & pandas for ML')).toBeTruthy()
    expect(screen.getByText('transform returns one value per row')).toBeTruthy()
    expect(screen.getByText('pandas_groupby.ipynb')).toBeTruthy()
    expect(queries.at(-1)).toBe('transform')
  })

  it('arrow keys move through every hit and Enter opens it', async () => {
    const h = open()
    const box = screen.getByRole('combobox', { name: /search/i })
    fireEvent.change(box, { target: { value: 'transform' } })
    await screen.findByText('NumPy & pandas for ML')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(h.onLesson).toHaveBeenCalledWith('s1')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(h.onIdea).toHaveBeenCalledWith(7)
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(h.onFile).toHaveBeenCalledWith(3)
  })

  it('Esc closes, and an empty box searches nothing', async () => {
    const h = open()
    const box = screen.getByRole('combobox', { name: /search/i })
    fireEvent.change(box, { target: { value: '  ' } })
    await new Promise((r) => setTimeout(r, 200))
    expect(queries).toEqual([])
    fireEvent.keyDown(box, { key: 'Escape' })
    await waitFor(() => expect(h.onClose).toHaveBeenCalled())
  })
})
