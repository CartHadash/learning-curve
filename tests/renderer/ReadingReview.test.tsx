// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReadingReview } from '../../src/renderer/src/papers/ReadingReview'
import type { AttemptDetail } from '../../src/shared/ipc'

const invoke = vi.fn(async () => undefined)
afterEach(cleanup)
beforeEach(() => {
  invoke.mockClear()
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

/** Made-up attempt: one photographed question, its two parts read, one bit unsure. */
const detail = (status: 'reading' | 'read'): AttemptDetail => ({
  attempt: {
    id: 'att',
    paperId: 'p',
    mode: 'print',
    startedAt: 't',
    secondsUsed: 0,
    answers: {},
    photos: { q1: ['/u/1.jpg'] },
    draft: null,
    confirmed: null,
    reading: [
      { questionId: 'q1', label: 'a', text: 'x = 7', unsure: ['7'] },
      { questionId: 'q1', label: 'b', text: 'y = 2', unsure: [] }
    ],
    status,
    error: null
  },
  paper: {
    id: 'p',
    title: 'Made-up mock',
    description: '',
    subject: 'Math AA HL',
    paper: 'Paper 1',
    topics: [],
    minutes: 30,
    calculator: false,
    mix: 'new',
    model: 'sonnet',
    effort: 'medium',
    status: 'ready',
    error: null,
    createdAt: 't'
  },
  questions: [
    {
      id: 'q1',
      paperId: 'p',
      position: 1,
      topic: 'Vectors',
      parts: ['a', 'b'].map((label) => ({
        label,
        prompt: 'P',
        marks: 2,
        kind: 'math',
        scheme: []
      })),
      pastQuestionId: null,
      source: null
    }
  ]
})

describe('ReadingReview', () => {
  it('says the photos are being read, with nothing marked yet', () => {
    render(<ReadingReview detail={detail('reading')} />)
    expect(screen.getByText(/being read/i)).toBeTruthy()
  })

  it('shows each write-out beside its photo with the unsure bits flagged', () => {
    render(<ReadingReview detail={detail('read')} />)
    expect(screen.getAllByRole('img').length).toBeGreaterThan(0)
    expect(screen.getByText(/not sure about “7”/i)).toBeTruthy()
    expect((screen.getByLabelText(/part \(a\)/i) as HTMLTextAreaElement).value).toBe('x = 7')
  })

  it('a corrected part can be reported, and approving sends his version', () => {
    render(<ReadingReview detail={detail('read')} />)
    expect(screen.queryByRole('button', { name: /report a bad reading/i })).toBeNull()
    fireEvent.change(screen.getByLabelText(/part \(a\)/i), { target: { value: 'x = 1' } })
    fireEvent.click(screen.getByRole('button', { name: /report a bad reading/i }))
    expect(invoke).toHaveBeenCalledWith('papers:report-reading', {
      id: 'att',
      questionId: 'q1',
      label: 'a',
      text: 'x = 1'
    })
    fireEvent.click(screen.getByRole('button', { name: /this is what i wrote/i }))
    expect(invoke).toHaveBeenCalledWith('papers:approve-reading', {
      id: 'att',
      reading: [
        { questionId: 'q1', label: 'a', text: 'x = 1' },
        { questionId: 'q1', label: 'b', text: 'y = 2' }
      ]
    })
  })
})
