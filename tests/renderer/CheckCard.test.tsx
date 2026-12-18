// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { CheckCard } from '../../src/renderer/src/lesson/CheckCard'
import type { Check } from '../../src/core/types'

afterEach(cleanup)

const choice: Check = {
  id: 'c1',
  sessionId: 's',
  messageSeq: 2,
  kind: 'choice',
  prompt: 'Which vector is normal to $2x - y + 3z = 5$?',
  options: ['$(2,-1,3)$', '$(5,0,0)$', '$(1,1,1)$'],
  correctIndex: 0,
  explanation: 'The coefficients of x, y and z.',
  createdAt: ''
}

const submitButton = (): HTMLButtonElement => screen.getByRole('button', { name: /submit/i })
const slider = (): HTMLInputElement => screen.getByRole('slider', { name: /how sure/i })
const setConfidence = (v: number): void => {
  fireEvent.change(slider(), { target: { value: String(v) } })
}

describe('CheckCard: choice', () => {
  it('enables Submit as soon as an option is chosen; confidence is optional', () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    expect(submitButton().disabled).toBe(true)
    fireEvent.click(screen.getAllByRole('radio')[0])
    expect(submitButton().disabled).toBe(false)
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({ choiceIndex: 0 })
  })

  it('asks for confidence on a slider in 10% steps that starts unset', () => {
    render(<CheckCard check={choice} onSubmit={vi.fn()} />)
    expect(slider().step).toBe('10')
    expect(slider().getAttribute('aria-valuetext')).toMatch(/not set/i)
    setConfidence(70)
    expect(slider().getAttribute('aria-valuetext')).toBe('70%')
    expect(screen.getByText('70%')).toBeTruthy()
  })

  it('submits the choice, the chosen confidence and the thinking', () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    fireEvent.click(screen.getAllByRole('radio')[2])
    setConfidence(40)
    fireEvent.change(screen.getByLabelText(/your thinking/i), {
      target: { value: 'all ones looked safe' }
    })
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({
      choiceIndex: 2,
      confidence: 40,
      thinking: 'all ones looked safe'
    })
  })

  it('Clear takes the confidence back to unset', () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    fireEvent.click(screen.getAllByRole('radio')[1])
    setConfidence(80)
    fireEvent.click(screen.getByRole('button', { name: /clear/i }))
    expect(slider().getAttribute('aria-valuetext')).toMatch(/not set/i)
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({ choiceIndex: 1 })
  })

  it('tags the card as a probe, and offers no photo on multiple choice', () => {
    render(<CheckCard check={choice} onSubmit={vi.fn()} />)
    expect(screen.getByText(/^probe$/i)).toBeTruthy()
    expect(screen.queryByLabelText(/add a photo/i)).toBeNull()
  })

  it('tags a teaching check as a check', () => {
    render(<CheckCard check={{ ...choice, nodeId: 'n1' }} onSubmit={vi.fn()} />)
    expect(screen.getByText(/^check$/i)).toBeTruthy()
  })

  it('"I don\'t know" submits without a confidence', () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    fireEvent.click(screen.getByRole('button', { name: /i don.t know/i }))
    expect(onSubmit).toHaveBeenCalledWith({ dontKnow: true })
  })

  it('locks immediately after submitting, so it cannot be sent twice', () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    fireEvent.click(screen.getAllByRole('radio')[0])
    fireEvent.click(submitButton())
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(submitButton().disabled).toBe(true)
  })

  it('opens again when the answer was refused before it was saved (review 2026-12-17)', async () => {
    const onSubmit = vi.fn(async () => false)
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    fireEvent.click(screen.getAllByRole('radio')[0])
    fireEvent.click(submitButton())
    await waitFor(() => expect(submitButton().disabled).toBe(false))
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it('stays locked when the answer went through', async () => {
    const onSubmit = vi.fn(async () => true)
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    fireEvent.click(screen.getAllByRole('radio')[0])
    fireEvent.click(submitButton())
    await Promise.resolve()
    await Promise.resolve()
    expect(submitButton().disabled).toBe(true)
  })
})

describe('CheckCard: other kinds', () => {
  it('a clarifying question has no confidence slider', () => {
    const onSubmit = vi.fn()
    render(
      <CheckCard
        check={{ ...choice, kind: 'question', prompt: 'Which level?', options: undefined }}
        onSubmit={onSubmit}
      />
    )
    expect(screen.queryByRole('slider')).toBeNull()
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'HL' } })
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({ text: 'HL' })
  })

  it('a question with chips sends every chosen chip; its reply box opens only under Other', () => {
    const onSubmit = vi.fn()
    render(
      <CheckCard
        check={{ ...choice, kind: 'question', prompt: 'Which?', options: ['SL', 'HL', 'Paper 1'] }}
        onSubmit={onSubmit}
      />
    )
    expect(screen.queryByLabelText(/your answer/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'HL' }))
    fireEvent.click(screen.getByRole('button', { name: 'Paper 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Other' }))
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'exam soon' } })
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({ text: 'HL; Paper 1; exam soon' })
  })

  it('an explain check submits its text with or without a confidence', () => {
    const onSubmit = vi.fn()
    render(
      <CheckCard check={{ ...choice, kind: 'explain', options: undefined }} onSubmit={onSubmit} />
    )
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'Because…' } })
    setConfidence(60)
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({ text: 'Because…', confidence: 60 })
  })
})

describe('CheckCard: answered', () => {
  it('shows the verdict and explanation instead of inputs', () => {
    render(
      <CheckCard
        check={{ ...choice, answer: { choiceIndex: 1, confidence: 80 }, verdict: 'incorrect' }}
        onSubmit={vi.fn()}
      />
    )
    expect(screen.queryByRole('button', { name: /submit/i })).toBeNull()
    expect(screen.getByText(/not quite/i)).toBeTruthy()
    expect(screen.getByText(/coefficients of x, y and z/)).toBeTruthy()
    expect(screen.getByText(/80%/)).toBeTruthy()
  })

  it('keeps every option on show, marking his pick and the right answer', () => {
    render(
      <CheckCard
        check={{ ...choice, answer: { choiceIndex: 1, confidence: 80 }, verdict: 'incorrect' }}
        onSubmit={vi.fn()}
      />
    )
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0].getAttribute('data-mark')).toBe('right')
    expect(rows[1].getAttribute('data-mark')).toBe('wrong')
    expect(rows[2].getAttribute('data-mark')).toBeNull()
    expect(within(rows[1]).getByText(/your answer/i)).toBeTruthy()
  })

  it('tags a "don\'t know" answer', () => {
    render(
      <CheckCard
        check={{ ...choice, answer: { dontKnow: true }, verdict: 'incorrect' }}
        onSubmit={vi.fn()}
      />
    )
    expect(screen.getByText(/didn.t know/i)).toBeTruthy()
  })
})

describe('CheckCard: predictions and the thinking box', () => {
  it('labels a prediction', () => {
    render(<CheckCard check={{ ...choice, purpose: 'predict', nodeId: 'n1' }} onSubmit={vi.fn()} />)
    expect(screen.getByText(/predict first/i)).toBeTruthy()
  })

  it('a teaching check has one thinking box, with no field about the reading', () => {
    const onSubmit = vi.fn()
    const { container } = render(
      <CheckCard check={{ ...choice, nodeId: 'n1' }} onSubmit={onSubmit} />
    )
    expect(container.querySelectorAll('textarea.thinking')).toHaveLength(1)
    expect(container.querySelector('.thinking-more .field-label')).toBeNull()
    fireEvent.click(screen.getAllByRole('radio')[0])
    fireEvent.change(screen.getByLabelText(/your thinking/i), {
      target: { value: 'the normal confused me' }
    })
    fireEvent.click(submitButton())
    expect(onSubmit.mock.calls[0][0].thinking).toBe('the normal confused me')
    expect(onSubmit.mock.calls[0][0].readingThinking).toBeUndefined()
  })

  it('an answered wrong prediction is not marked as a miss', () => {
    render(
      <CheckCard
        check={{
          ...choice,
          purpose: 'predict',
          nodeId: 'n1',
          answer: { choiceIndex: 1 },
          verdict: 'incorrect'
        }}
        onSubmit={vi.fn()}
      />
    )
    expect(screen.queryByText(/not quite/i)).toBeNull()
    expect(screen.getByText(/your prediction/i)).toBeTruthy()
  })
})

describe('CheckCard: keyboard', () => {
  it('number keys pick an option and ⌘Enter submits', () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={choice} onSubmit={onSubmit} />)
    fireEvent.keyDown(window, { key: '2' })
    expect((screen.getAllByRole('radio')[1] as HTMLInputElement).checked).toBe(true)
    fireEvent.keyDown(window, { key: 'Enter', metaKey: true })
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ choiceIndex: 1 }))
  })

  it('number keys do nothing while he types in a thinking field', () => {
    render(<CheckCard check={choice} onSubmit={vi.fn()} />)
    const thinking = screen.getByPlaceholderText(/what you think/i)
    thinking.focus()
    fireEvent.keyDown(thinking, { key: '2' })
    expect(screen.getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false)
  })
})

describe('CheckCard: photos from the inbox', () => {
  it('takes the inbox photos once and says so, so later checks start empty', () => {
    ;(window as unknown as { lc: unknown }).lc = {
      invoke: vi.fn(),
      on: vi.fn(() => () => undefined)
    }
    const written: Check = {
      ...choice,
      id: 'c9',
      kind: 'explain',
      options: undefined,
      correctIndex: undefined
    }
    const taken = vi.fn()
    const { rerender } = render(
      <CheckCard
        check={written}
        onSubmit={vi.fn()}
        initialPhotos={['/u/2026-11/a.jpg']}
        onPhotosTaken={taken}
      />
    )
    expect(screen.getAllByRole('img')).toHaveLength(1)
    expect(taken).toHaveBeenCalledTimes(1)
    rerender(
      <CheckCard
        check={written}
        onSubmit={vi.fn()}
        initialPhotos={['/u/2026-11/a.jpg']}
        onPhotosTaken={taken}
      />
    )
    expect(taken).toHaveBeenCalledTimes(1)
  })
})

describe('CheckCard: earned moments only when earned (leftovers 2026-12-03)', () => {
  const answered: Check = {
    ...choice,
    answer: { choiceIndex: 0 },
    verdict: 'correct'
  } as Check

  it('a check answered before the card appeared is still', () => {
    const { container } = render(<CheckCard check={answered} onSubmit={vi.fn()} />)
    expect(container.querySelector('.check-card.answered')?.getAttribute('data-still')).toBe('true')
  })

  it('a check answered now draws its mark', () => {
    const { container, rerender } = render(<CheckCard check={choice} onSubmit={vi.fn()} />)
    rerender(<CheckCard check={answered} onSubmit={vi.fn()} />)
    const card = container.querySelector('.check-card.answered')
    expect(card).not.toBeNull()
    expect(card?.hasAttribute('data-still')).toBe(false)
    expect(container.querySelector('.drawn-check')).not.toBeNull()
  })
})

describe('CheckCard: re-marked by the tutor', () => {
  const remarked: Check = {
    ...choice,
    correctIndex: 1,
    answer: { choiceIndex: 0, confidence: 90 },
    verdict: 'correct',
    regrade: {
      from: 'incorrect',
      reason: 'The coefficients give the normal, so yours is right.',
      at: ''
    }
  }

  it('shows the new mark and the tutor’s reason, and hides the explanation written for the wrong key', () => {
    render(<CheckCard check={remarked} onSubmit={vi.fn()} />)
    expect(screen.getByText('Correct')).toBeTruthy()
    expect(
      screen.getByText(
        'Your tutor re-marked this answer: The coefficients give the normal, so yours is right.'
      )
    ).toBeTruthy()
    expect(screen.queryByText(/coefficients of x, y and z/)).toBeNull()
  })

  it('marks only his own pick, since the stored key was the mistake', () => {
    render(<CheckCard check={remarked} onSubmit={vi.fn()} />)
    const rows = screen.getAllByRole('listitem')
    expect(rows[0].getAttribute('data-mark')).toBe('right')
    expect(rows[1].getAttribute('data-mark')).toBeNull()
  })

  it('a maths answer keeps its explanation', () => {
    render(
      <CheckCard
        check={{
          ...choice,
          kind: 'math',
          options: undefined,
          correctIndex: undefined,
          expectedLatex: 'x+1',
          answer: { latex: '1+x' },
          verdict: 'correct',
          regrade: { from: 'incorrect', reason: 'Same expression, other order.', at: '' }
        }}
        onSubmit={vi.fn()}
      />
    )
    expect(screen.getByText(/Your tutor re-marked this answer/)).toBeTruthy()
    expect(screen.getByText(/coefficients of x, y and z/)).toBeTruthy()
  })
})
