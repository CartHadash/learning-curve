// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NewPaperForm } from '../../src/renderer/src/papers/NewPaperForm'

afterEach(cleanup)
beforeEach(() => {
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async () => ({ model: 'sonnet', effort: 'high' })),
    on: vi.fn(() => () => undefined)
  }
})

describe('NewPaperForm', () => {
  it('sends subject, topics, minutes, calculator, mix and description', () => {
    const onCreate = vi.fn()
    render(<NewPaperForm subjects={['Math AA HL']} onCreate={onCreate} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/subject/i), { target: { value: 'Math AA HL' } })
    fireEvent.change(screen.getByLabelText(/^paper$/i), { target: { value: 'Paper 1' } })
    fireEvent.change(screen.getByLabelText(/topics/i), { target: { value: 'Vectors, Calculus' } })
    fireEvent.change(screen.getByLabelText(/minutes/i), { target: { value: '45' } })
    fireEvent.click(screen.getByLabelText(/calculator allowed/i))
    fireEvent.click(screen.getByRole('radio', { name: /mix in past questions/i }))
    fireEvent.change(screen.getByLabelText(/describe the paper/i), {
      target: { value: 'Harder on vectors' }
    })
    fireEvent.click(screen.getByRole('button', { name: /write the paper/i }))
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Math AA HL',
        paper: 'Paper 1',
        topics: ['Vectors', 'Calculus'],
        minutes: 45,
        calculator: true,
        mix: 'mixed',
        description: 'Harder on vectors'
      })
    )
  })

  it('needs a subject and a sensible time', () => {
    render(<NewPaperForm subjects={[]} onCreate={vi.fn()} onCancel={vi.fn()} />)
    expect(
      (screen.getByRole('button', { name: /write the paper/i }) as HTMLButtonElement).disabled
    ).toBe(true)
  })
  it('a gap opens on its own subject, even with no past papers for it', () => {
    render(
      <NewPaperForm
        subjects={['Math AA HL']}
        initial={{ subjectId: 'physics-sl', subjectName: 'Physics SL', topics: 'Kinematics' }}
        onCreate={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    expect((screen.getByLabelText(/subject/i) as HTMLInputElement).value).toBe('Physics SL')
    expect((screen.getByLabelText(/topics/i) as HTMLInputElement).value).toBe('Kinematics')
  })

  it('a double-click on Write the paper starts it once', async () => {
    let finish: () => void = () => undefined
    const onCreate = vi.fn(() => new Promise<void>((r) => (finish = r)))
    render(<NewPaperForm subjects={['Math AA HL']} onCreate={onCreate} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/subject/i), { target: { value: 'Math AA HL' } })
    fireEvent.change(screen.getByLabelText(/^paper$/i), { target: { value: 'Paper 1' } })
    fireEvent.change(screen.getByLabelText(/minutes/i), { target: { value: '45' } })
    const write = screen.getByRole('button', { name: /write the paper/i })
    fireEvent.click(write)
    fireEvent.click(write)
    expect(onCreate).toHaveBeenCalledTimes(1)
    finish()
  })
})
