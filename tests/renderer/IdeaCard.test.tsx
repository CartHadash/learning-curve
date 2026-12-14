// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { IdeaCard } from '../../src/renderer/src/graph/IdeaCard'
import type { Proposition } from '../../src/core/graph/types'

afterEach(cleanup)

const idea = (id: number, text: string, name: string | null = null): Proposition => ({
  id,
  name,
  text,
  createdAt: '',
  updatedAt: ''
})

const views = idea(
  1,
  'Basic slices share memory with the array, so writes show through.',
  'Views vs copies'
)
const arrays = idea(2, 'An ndarray holds one type in a fixed shape.', 'Arrays')
const strides = idea(3, 'Strides say how many bytes to step along each axis of an array.')
const broadcasting = idea(4, 'Shapes are compared from the right.', 'Broadcasting')

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (channel: string, req: Record<string, unknown>) => {
    if (channel === 'graph:idea')
      return {
        idea: views,
        areaName: 'Programming',
        from: [{ kind: 'session', sourceId: 's1', label: 'NumPy and pandas basics' }],
        chains: [
          {
            id: 7,
            premises: [arrays, strides],
            conclusion: views,
            note: 'slices reuse the buffer'
          },
          { id: 8, premises: [views], conclusion: broadcasting, note: null }
        ]
      }
    if (channel === 'graph:update') return { ...views, text: req.text, name: req.name }
    return null
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke }
})

describe('IdeaCard', () => {
  it('heads the card with the name and puts the statement below it', async () => {
    render(<IdeaCard id={1} onChanged={vi.fn()} onDeleted={vi.fn()} onOpenLesson={vi.fn()} />)
    const heading = await screen.findByRole('heading', { name: 'Views vs copies' })
    expect(heading).toBeTruthy()
    expect(screen.getByText(/Basic slices share memory/)).toBeTruthy()
  })

  it('From is the lesson short name with an arrow, and opens the lesson', async () => {
    const onOpenLesson = vi.fn()
    render(<IdeaCard id={1} onChanged={vi.fn()} onDeleted={vi.fn()} onOpenLesson={onOpenLesson} />)
    const link = await screen.findByRole('button', { name: /NumPy and pandas basics/ })
    expect(link.textContent).toContain('↗')
    fireEvent.click(link)
    expect(onOpenLesson).toHaveBeenCalledWith('s1')
  })

  it('shows Builds on and Leads to lines by name, with the note, and no table', async () => {
    const { container } = render(
      <IdeaCard id={1} onChanged={vi.fn()} onDeleted={vi.fn()} onOpenLesson={vi.fn()} />
    )
    await screen.findByRole('heading', { name: 'Views vs copies' })
    expect(container.querySelector('table')).toBeNull()
    const lines = [...container.querySelectorAll('.idea-chain')].map((l) => l.textContent)
    expect(lines[0]).toMatch(
      /^Builds on\s*Arrays and Strides say how many bytes.*…: slices reuse the buffer$/
    )
    expect(lines[1]).toMatch(/^Leads to\s*Broadcasting$/)
  })

  it('editing shows the name and the description, and saving sends both', async () => {
    render(<IdeaCard id={1} onChanged={vi.fn()} onDeleted={vi.fn()} onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const name = screen.getByRole('textbox', { name: 'Idea name' }) as HTMLInputElement
    expect(name.value).toBe('Views vs copies')
    fireEvent.change(name, { target: { value: 'Views and copies' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Idea text' }), { key: 'Enter' })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('graph:update', {
        id: 1,
        text: views.text,
        name: 'Views and copies'
      })
    )
  })
})
