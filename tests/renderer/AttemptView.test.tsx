// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AttemptView } from '../../src/renderer/src/papers/AttemptView'

afterEach(cleanup)

const detail = (mode: 'app' | 'print', answers = {}): unknown => ({
  attempt: {
    id: 'a1',
    paperId: 'p',
    mode,
    startedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    secondsUsed: 0,
    answers,
    photos: {},
    draft: null,
    confirmed: null,
    status: 'sitting',
    error: null
  },
  paper: {
    id: 'p',
    title: 'Vectors paper',
    minutes: 30,
    calculator: false,
    subject: 'Math AA HL',
    paper: 'Paper 1'
  },
  questions: [
    {
      id: 'q1',
      paperId: 'p',
      position: 1,
      topic: 'Vectors',
      pastQuestionId: null,
      source: null,
      parts: [
        { label: 'a', prompt: 'Explain why n is normal.', marks: 2, kind: 'explain', scheme: [] },
        { label: 'b', prompt: 'Explain the distance.', marks: 3, kind: 'explain', scheme: [] }
      ]
    },
    {
      id: 'q2',
      paperId: 'p',
      position: 2,
      topic: 'Vectors',
      pastQuestionId: null,
      source: null,
      parts: [{ label: 'a', prompt: 'Explain the angle.', marks: 4, kind: 'explain', scheme: [] }]
    }
  ]
})

const mount = (d: unknown): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) => (channel === 'papers:attempt' ? d : undefined))
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  render(<AttemptView attemptId="a1" onDone={vi.fn()} />)
  return invoke
}

describe('AttemptView', () => {
  it('answers and time used survive leaving and coming back', async () => {
    mount(detail('app', { 'q1:a': { text: 'It is perpendicular to every line in the plane.' } }))
    const box = (await screen.findAllByLabelText(/your answer/i))[0] as HTMLTextAreaElement
    expect(box.value).toBe('It is perpendicular to every line in the plane.')
    expect(screen.getByText(/2[45]:\d\d left/)).toBeTruthy()
  })

  it('saves answers as he types and moves between questions', async () => {
    const invoke = mount(detail('app'))
    const box = (await screen.findAllByLabelText(/your answer/i))[0]
    fireEvent.change(box, { target: { value: 'Because n·v = 0.' } })
    fireEvent.click(screen.getByRole('button', { name: /next question/i }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'papers:save-answers',
        expect.objectContaining({ id: 'a1', answers: { 'q1:a': { text: 'Because n·v = 0.' } } })
      )
    )
    expect(screen.getByText('Explain the angle.')).toBeTruthy()
  })

  it('leaving the screen saves what he typed', async () => {
    const invoke = mount(detail('app'))
    const box = (await screen.findAllByLabelText(/your answer/i))[0]
    fireEvent.change(box, { target: { value: 'Typed, then left.' } })
    cleanup()
    expect(invoke).toHaveBeenCalledWith(
      'papers:save-answers',
      expect.objectContaining({ answers: { 'q1:a': { text: 'Typed, then left.' } } })
    )
  })

  it('autosaves while he keeps typing, without waiting for a pause', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const invoke = mount(detail('app'))
      const box = (await screen.findAllByLabelText(/your answer/i))[0]
      for (let i = 1; i <= 12; i++) {
        fireEvent.change(box, { target: { value: 'x'.repeat(i) } })
        await vi.advanceTimersByTimeAsync(1000)
      }
      expect(invoke.mock.calls.some((c) => c[0] === 'papers:save-answers')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('submit names unanswered parts before sending', async () => {
    const invoke = mount(detail('app', { 'q1:a': { text: 'x' } }))
    fireEvent.click(await screen.findByRole('button', { name: /hand it in/i }))
    expect(screen.getByRole('alert').textContent).toMatch(/1\(b\) and 2/)
    expect(invoke).not.toHaveBeenCalledWith('papers:submit', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: /hand it in anyway/i }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('papers:submit', expect.objectContaining({ id: 'a1' }))
    )
  })

  it('a printed attempt takes photos per question and the time used', async () => {
    const invoke = mount(detail('print'))
    expect(await screen.findAllByLabelText(/add a photo/i)).toHaveLength(2)
    fireEvent.change(screen.getByLabelText(/minutes you took/i), { target: { value: '28' } })
    fireEvent.click(screen.getByRole('button', { name: /hand it in/i }))
    fireEvent.click(screen.getByRole('button', { name: /hand it in anyway/i }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'papers:submit',
        expect.objectContaining({ id: 'a1', secondsUsed: 28 * 60 })
      )
    )
  })

  it('when the clock reaches 0 it says time is up and offers to hand in, never on its own', async () => {
    const late = detail('app') as { attempt: { startedAt: string } }
    late.attempt.startedAt = new Date(Date.now() - 31 * 60_000).toISOString()
    const invoke = mount(late)
    expect(await screen.findByRole('timer')).toHaveProperty('textContent', 'Time is up')
    expect(screen.getByRole('status').textContent).toMatch(/time is up/i)
    expect(invoke).not.toHaveBeenCalledWith('papers:submit', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Hand it in now' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('papers:submit', expect.objectContaining({ id: 'a1' }))
    )
  })

  it('shows a real question as its page band, the way the paper page does', async () => {
    const d = detail('app') as Record<string, unknown>
    d.past = {
      q1: {
        pastQuestionId: 7,
        fileId: 3,
        picture: true,
        chosen: null,
        crop: [{ page: 2, top: 0.1, bottom: 0.4 }]
      }
    }
    mount(d)
    const img = (await screen.findByRole('img')) as HTMLImageElement
    expect(img.getAttribute('src')).toBe('lc-page://file-3/2?size=large&top=0.1&bottom=0.4')
    expect(screen.queryByText('Explain why n is normal.')).toBeNull()
    // He still answers each part, under its label and marks.
    expect(screen.getAllByLabelText(/your answer/i)).toHaveLength(2)
    expect(screen.getByText('[2]')).toBeTruthy()
  })

  it('keeps the retyped text when the question shows as text', async () => {
    const d = detail('app') as Record<string, unknown>
    d.past = {
      q1: { pastQuestionId: 7, fileId: 3, picture: false, chosen: 'text', crop: [] }
    }
    mount(d)
    expect(await screen.findByText('Explain why n is normal.')).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
  })
})
