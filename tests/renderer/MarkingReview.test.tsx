// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MarkingReview } from '../../src/renderer/src/papers/MarkingReview'

afterEach(cleanup)

const marks = [
  { questionId: 'q1', label: 'a', awarded: 2, codes: ['A2'], comment: 'Right.', lost: null },
  {
    questionId: 'q1',
    label: 'b',
    awarded: 1,
    codes: ['M1'],
    comment: 'Method only.',
    lost: 'Dropped the absolute value',
    pattern: 'sign'
  }
]
const detail = (status: 'draft' | 'confirmed'): unknown => ({
  attempt: {
    id: 'a1',
    paperId: 'p',
    mode: 'app',
    startedAt: '',
    secondsUsed: 600,
    answers: {},
    photos: {},
    draft: marks,
    confirmed: status === 'confirmed' ? marks : null,
    status,
    error: null
  },
  paper: { id: 'p', title: 'Vectors paper', minutes: 20, subject: 'Math AA HL', paper: 'Paper 1' },
  questions: [
    {
      id: 'q1',
      paperId: 'p',
      position: 1,
      topic: 'Vectors',
      pastQuestionId: null,
      source: null,
      parts: [
        { label: 'a', prompt: 'Find n.', marks: 2, kind: 'math', scheme: [] },
        { label: 'b', prompt: 'Find d.', marks: 5, kind: 'math', scheme: [] }
      ]
    }
  ]
})

const mount = (d: unknown): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) =>
    channel === 'papers:attempt'
      ? d
      : channel === 'papers:practise-lost'
        ? { sessionId: 's9' }
        : channel === 'papers:confirm'
          ? {
              lostTopics: ['Vectors'],
              trackerError:
                "Learning Curve can't write in /x. Choose another folder for the tracker."
            }
          : undefined
  )
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

describe('MarkingReview', () => {
  it('confirm waits until every lost mark has a mistake named', async () => {
    const d = detail('draft') as { attempt: { draft: Array<Record<string, unknown>> } }
    d.attempt.draft = d.attempt.draft.map((m) => ({ ...m, pattern: null }))
    mount(d)
    render(<MarkingReview attemptId="a1" onPractise={vi.fn()} />)
    const confirm = await screen.findByRole('button', { name: /confirm these marks/i })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/choose the mistake behind each lost mark/i)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Mistake in part b'), { target: { value: 'sign' } })
    expect((confirm as HTMLButtonElement).disabled).toBe(false)
  })

  it("the review lets him change a part's topic and pattern", async () => {
    const d = detail('draft') as Record<string, unknown>
    d.topics = [
      { id: 'g_vec', name: 'Vectors basics & dot product' },
      { id: 'g_plane', name: 'Planes & intersections' }
    ]
    const invoke = mount(d)
    render(<MarkingReview attemptId="a1" onPractise={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Topic for part b'), {
      target: { value: 'g_plane' }
    })
    expect(invoke).toHaveBeenCalledWith('papers:edit-mark', {
      id: 'a1',
      questionId: 'q1',
      label: 'b',
      awarded: 1,
      topicId: 'g_plane'
    })
    fireEvent.change(screen.getByLabelText('Mistake in part b'), { target: { value: 'rounding' } })
    expect(invoke).toHaveBeenCalledWith('papers:edit-mark', {
      id: 'a1',
      questionId: 'q1',
      label: 'b',
      awarded: 1,
      pattern: 'rounding'
    })
    // A part with full marks has no mistake to name.
    expect(screen.queryByLabelText('Mistake in part a')).toBeNull()
  })

  it('shows the draft as a table, highlights lost marks, and lets him change a mark', async () => {
    const invoke = mount(detail('draft'))
    render(<MarkingReview attemptId="a1" onPractise={vi.fn()} />)
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[2].getAttribute('data-lost')).toBe('true')
    expect(within(rows[2]).getByText(/dropped the absolute value/i)).toBeTruthy()
    expect(screen.getByText(/3 of 7 marks/)).toBeTruthy()
    fireEvent.change(within(rows[2]).getByRole('spinbutton'), { target: { value: '2' } })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('papers:edit-mark', {
        id: 'a1',
        questionId: 'q1',
        label: 'b',
        awarded: 2
      })
    )
  })

  it('a draft is only saved as his marks when he confirms', async () => {
    const invoke = mount(detail('draft'))
    render(<MarkingReview attemptId="a1" onPractise={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /confirm these marks/i }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('papers:confirm', { id: 'a1' }))
  })

  it('tells him when confirming could not update the tracker', async () => {
    mount(detail('draft'))
    render(<MarkingReview attemptId="a1" onPractise={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /confirm these marks/i }))
    expect(await screen.findByText(/can't write in \/x/i)).toBeTruthy()
  })

  it('practise what he lost marks on starts practice', async () => {
    mount(detail('confirmed'))
    const onPractise = vi.fn()
    render(<MarkingReview attemptId="a1" onPractise={onPractise} />)
    fireEvent.click(await screen.findByRole('button', { name: /practise what i lost marks on/i }))
    await waitFor(() => expect(onPractise).toHaveBeenCalledWith('s9'))
  })

  it('once confirmed, shows his marks per topic', async () => {
    mount(detail('confirmed'))
    render(<MarkingReview attemptId="a1" onPractise={vi.fn()} />)
    const table = await screen.findByRole('table', { name: /by topic/i })
    expect(within(table).getByText('Vectors')).toBeTruthy()
    expect(within(table).getByText('3 of 7')).toBeTruthy()
  })

  it('a double-click on Confirm these marks confirms once', async () => {
    const invoke = mount(detail('draft'))
    render(<MarkingReview attemptId="a1" onPractise={vi.fn()} />)
    const confirm = await screen.findByRole('button', { name: 'Confirm these marks' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('papers:confirm', { id: 'a1' }))
    expect(invoke.mock.calls.filter(([c]) => c === 'papers:confirm')).toHaveLength(1)
  })
})
