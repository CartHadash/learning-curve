// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProblemCard } from '../../src/renderer/src/practice/ProblemCard'
import type { ProblemView } from '../../src/core/practice/types'

afterEach(cleanup)
// The editor loads lazily; under a busy full run that can take longer than the 5 s default.
vi.setConfig({ testTimeout: 15_000 })

const open: ProblemView = {
  id: 'p1',
  sessionId: 's',
  seq: 1,
  messageSeq: 2,
  mode: 'discriminate',
  kind: 'choice',
  prompt: 'Which vector is normal to $2x-y+3z=5$?',
  options: ['$(2,-1,3)$', '$(5,0,0)$'],
  correctIndex: 0,
  targetIds: [1],
  hints: [],
  createdAt: ''
}
const noop = { onAnswer: vi.fn(), onHint: vi.fn(), onSkip: vi.fn() }

describe('ProblemCard', () => {
  it('shows the mode and a retest tag', () => {
    render(<ProblemCard problem={{ ...open, retestOf: 'p0' }} disabled={false} {...noop} />)
    expect(screen.getByText(/^tell apart$/i)).toBeTruthy()
    expect(screen.getByText(/^retest$/i)).toBeTruthy()
  })

  it('asks for a hint and lists hints by level', () => {
    const onHint = vi.fn()
    render(
      <ProblemCard
        problem={{
          ...open,
          hints: [
            { level: 1, text: 'Look at the coefficients.' },
            { level: 3, text: 'n is (a,b,c).' }
          ]
        }}
        disabled={false}
        {...noop}
        onHint={onHint}
      />
    )
    expect(screen.getByText(/^nudge$/i)).toBeTruthy()
    expect(screen.getByText(/^key step$/i)).toBeTruthy()
    expect(screen.getByText('Look at the coefficients.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^hint$/i }))
    expect(onHint).toHaveBeenCalled()
  })

  it('submits the chosen option with its confidence', () => {
    const onAnswer = vi.fn()
    render(<ProblemCard problem={open} disabled={false} {...noop} onAnswer={onAnswer} />)
    fireEvent.click(screen.getAllByRole('radio')[1])
    fireEvent.change(screen.getByRole('slider', { name: /how sure/i }), { target: { value: '70' } })
    fireEvent.click(screen.getByRole('button', { name: /submit/i }))
    expect(onAnswer).toHaveBeenCalledWith({ choiceIndex: 1, confidence: 70 })
  })

  it('hides the model solution until the problem ends, then offers it folded', () => {
    const { rerender } = render(<ProblemCard problem={open} disabled={false} {...noop} />)
    expect(screen.queryByText(/model solution/i)).toBeNull()
    rerender(
      <ProblemCard
        problem={{
          ...open,
          answer: { choiceIndex: 1 },
          verdict: 'wrong',
          firstBreak: 'Took the constant as part of the normal.',
          modelSolution: 'Read the coefficients: (2,-1,3).',
          endedAt: 'x'
        }}
        disabled={false}
        {...noop}
      />
    )
    const details = screen.getByText(/model solution/i).closest('details')!
    expect(details.open).toBe(false)
    expect(screen.getByText('Took the constant as part of the normal.')).toBeTruthy()
    expect(screen.getByText(/^not quite$/i)).toBeTruthy()
  })

  it('skip asks nothing and sends skip', () => {
    const onSkip = vi.fn()
    render(<ProblemCard problem={open} disabled={false} {...noop} onSkip={onSkip} />)
    fireEvent.click(screen.getByRole('button', { name: /skip this one/i }))
    expect(onSkip).toHaveBeenCalled()
  })

  it('unlocks again if sending the answer fails', async () => {
    const onAnswer = vi.fn(async () => false) // the send failed
    render(<ProblemCard problem={open} disabled={false} {...noop} onAnswer={onAnswer} />)
    fireEvent.click(screen.getByRole('radio', { name: /2,-1,3/ }))
    const submit = screen.getByRole('button', { name: /submit/i }) as HTMLButtonElement
    fireEvent.click(submit)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(submit.disabled).toBe(false))
  })
})

describe('ProblemCard: code', () => {
  it('a code problem opens the editor and sends his code', async () => {
    ;(window as unknown as { lc: unknown }).lc = {
      invoke: vi.fn(),
      on: vi.fn(() => () => undefined)
    }
    const onAnswer = vi.fn()
    render(
      <ProblemCard
        problem={{
          ...open,
          kind: 'code',
          options: undefined,
          correctIndex: undefined,
          prompt: 'Group the prices by city and print the means.',
          code: { language: 'python', starter: 'import pandas as pd' }
        }}
        disabled={false}
        {...noop}
        onAnswer={onAnswer}
      />
    )
    await screen.findByRole('textbox', { name: 'Your code' }, { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: /submit/i }))
    expect(onAnswer).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'import pandas as pd', language: 'python', run: null })
    )
  })

  it('an explain problem that asks for code opens the editor and sends both', async () => {
    ;(window as unknown as { lc: unknown }).lc = {
      invoke: vi.fn(),
      on: vi.fn(() => () => undefined)
    }
    const onAnswer = vi.fn()
    render(
      <ProblemCard
        problem={{
          ...open,
          kind: 'explain',
          options: undefined,
          correctIndex: undefined,
          prompt: 'Write the line that adds the column, and say why it needs transform.'
        }}
        disabled={false}
        {...noop}
        onAnswer={onAnswer}
      />
    )
    const editor = await screen.findByRole('textbox', { name: 'Your code' }, { timeout: 8000 })
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), {
      target: { value: 'It keeps every row.' }
    })
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect ??= () => new DOMRect()
    const { EditorView } = await import('@codemirror/view')
    act(() => EditorView.findFromDOM(editor)!.dispatch({ changes: { from: 0, insert: 'x = 1' } }))
    fireEvent.click(screen.getByRole('button', { name: /submit/i }))
    expect(onAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'It keeps every row.',
        code: 'x = 1',
        language: 'python',
        run: null
      })
    )
  })
})
