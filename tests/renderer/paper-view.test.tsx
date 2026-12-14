// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PaperView } from '../../src/renderer/src/papers/PaperView'

afterEach(cleanup)

const detail = (picture: boolean): unknown => ({
  paper: {
    id: 'p1',
    title: 'Made-up paper',
    description: '',
    subject: 'Made-up Maths',
    paper: 'Paper 1',
    topics: [],
    minutes: 20,
    calculator: true,
    mix: 'past',
    model: 'sonnet',
    effort: 'medium',
    status: 'ready',
    error: null,
    createdAt: ''
  },
  marks: 4,
  questions: [
    {
      id: 'q1',
      paperId: 'p1',
      position: 1,
      topic: 'K1.2',
      parts: [
        { label: 'a', prompt: 'Solve the made-up equation.', marks: 4, kind: 'math', scheme: [] }
      ],
      pastQuestionId: 9,
      source: 'Made-up pack, question 7'
    }
  ],
  attempts: [],
  schemeOpen: true,
  past: {
    q1: {
      pastQuestionId: 9,
      fileId: 3,
      picture,
      chosen: null,
      crop: [{ page: 2, top: 0.1, bottom: 0.4 }]
    }
  }
})

const mount = (picture: boolean): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) =>
    channel === 'papers:get' ? detail(picture) : undefined
  )
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  render(<PaperView paperId="p1" onBack={vi.fn()} onSit={vi.fn()} />)
  return invoke
}

describe('PaperView real questions', () => {
  it('shows the retyped text with a switch to the picture', async () => {
    const invoke = mount(false)
    expect(await screen.findByText(/Solve the made-up equation/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show as picture' }))
    expect(invoke).toHaveBeenCalledWith('papers:show-as', { id: 9, showAs: 'picture' })
  })

  it('shows the page cut out, with a switch back to text', async () => {
    const invoke = mount(true)
    const img = (await screen.findByRole('img')) as HTMLImageElement
    expect(img.getAttribute('src')).toBe('lc-page://file-3/2?size=large&top=0.1&bottom=0.4')
    expect(screen.queryByText(/Solve the made-up equation/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show as text' }))
    expect(invoke).toHaveBeenCalledWith('papers:show-as', { id: 9, showAs: 'text' })
  })
})
