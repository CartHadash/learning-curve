// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { CheckCard } from '../../src/renderer/src/lesson/CheckCard'
import type { Check } from '../../src/core/types'

afterEach(cleanup)

// A made-up trace check.
const code = 'total = 0\nfor i in range(1, 3):\n    total += i'
const real = {
  variables: ['i', 'total'],
  rows: [
    { values: ['', '0'], output: '' },
    { values: ['1', '0'], output: '' },
    { values: ['1', '1'], output: '' }
  ]
}
const check = (over: Partial<Check> = {}): Check => ({
  id: 'c1',
  sessionId: 's1',
  messageSeq: 2,
  kind: 'trace',
  nodeId: 'n1',
  prompt: 'Fill in the trace table.',
  code: { language: 'python', starter: code, trace: ['i', 'total'] },
  createdAt: '',
  ...over
})

describe('trace checks', () => {
  it('show the code and a table with a column per variable and Output', () => {
    const { container } = render(<CheckCard check={check()} onSubmit={vi.fn()} />)
    expect(container.querySelector('pre')?.textContent).toContain('for i in range(1, 3):')
    const table = screen.getByRole('table', { name: /your trace table/i })
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['i', 'total', 'Output'])
    fireEvent.click(screen.getByRole('button', { name: /add row/i }))
    expect(within(table).getAllByRole('row')).toHaveLength(3)
  })

  it('on submit, the app records the real trace and sends both tables', async () => {
    const invoke = vi.fn(async () => ({
      output: '',
      ok: true,
      timedOut: false,
      ms: 5,
      trace: real
    }))
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    const onSubmit = vi.fn()
    render(<CheckCard check={check()} onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Row 1, total'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(invoke).toHaveBeenCalledWith('code:run', {
      language: 'python',
      code,
      trace: ['i', 'total']
    })
    expect(onSubmit.mock.calls[0][0].trace).toEqual({
      rows: [['', '0', '']],
      variables: ['i', 'total'],
      real
    })
  })

  it('answered: marks the cells that differ and shows the real trace', () => {
    const { container } = render(
      <CheckCard
        check={check({
          answer: {
            trace: {
              rows: [
                ['', '0', ''],
                ['1', '5', '']
              ],
              real
            }
          },
          verdict: 'judge',
          answeredAt: ''
        })}
        onSubmit={vi.fn()}
      />
    )
    expect(container.querySelectorAll('td[data-mark="wrong"]')).toHaveLength(1)
    expect(screen.getByRole('table', { name: /real trace/i })).toBeTruthy()
  })
})

describe('trace checks: no real trace (review: Important 3)', () => {
  it('answered without a real trace: keeps his columns and says why', () => {
    render(
      <CheckCard
        check={check({
          answer: {
            trace: {
              rows: [['1', '0', '']],
              variables: ['i', 'total'],
              stopped: 'The code ran too long to trace.'
            }
          },
          verdict: 'judge',
          answeredAt: ''
        })}
        onSubmit={vi.fn()}
      />
    )
    const table = screen.getByRole('table', { name: /your trace table/i })
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['i', 'total', 'Output'])
    expect(screen.getByText(/ran too long to trace/)).toBeTruthy()
  })

  it('a run that times out is sent with the reason, and the card says it is running meanwhile', async () => {
    let finish: (v: unknown) => void = () => undefined
    const invoke = vi.fn(() => new Promise((r) => (finish = r)))
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    const onSubmit = vi.fn()
    render(<CheckCard check={check()} onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Row 1, total'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }))
    expect(await screen.findByText(/recording the real trace/i)).toBeTruthy()
    finish({ output: '', ok: false, timedOut: true, ms: 10000 })
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0].trace).toMatchObject({
      rows: [['', '0', '']],
      variables: ['i', 'total'],
      stopped: expect.stringMatching(/too long/)
    })
  })
})
