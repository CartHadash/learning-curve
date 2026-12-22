// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NewPaperForm } from '../../src/renderer/src/papers/NewPaperForm'

const topic = (id: string, name: string): Record<string, unknown> => ({
  id,
  subjectId: 'math-aa-hl',
  area: 'a',
  areaName: 'Area',
  code: id,
  name,
  position: 0,
  draft: false,
  edited: false
})
/** Made-up data: one subject with three topics, two of them shaky. */
const replies: Record<string, unknown> = {
  'lesson-options:defaults': { model: 'sonnet', effort: 'high' },
  'subjects:list': [
    {
      id: 'math-aa-hl',
      name: 'Math AA HL',
      short: 'Math',
      track: false,
      topics: [topic('v', 'Vectors'), topic('p', 'Probability'), topic('c', 'Calculus')]
    }
  ],
  'subjects:proficiency': [
    { topicId: 'v', level: 'shaky', score: 0.3 },
    { topicId: 'p', level: 'shaky', score: 0.4 },
    { topicId: 'c', level: 'secure', score: 0.9 }
  ],
  'marks:recurring': [],
  'countdown:fading': {},
  'today:get': { date: '2026-12-15', examDate: '', deadlines: [] }
}

afterEach(cleanup)
beforeEach(() => {
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string) => replies[channel] ?? null),
    on: vi.fn(() => () => undefined)
  }
})

describe('NewPaperForm', () => {
  it('sends subject, paper, minutes, calculator, mix and description as a full mock', () => {
    const onCreate = vi.fn()
    render(<NewPaperForm subjects={['Physics SL']} onCreate={onCreate} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/subject/i), { target: { value: 'Physics SL' } })
    fireEvent.change(screen.getByLabelText(/^paper$/i), { target: { value: 'Paper 1' } })
    fireEvent.change(screen.getByLabelText(/minutes/i), { target: { value: '45' } })
    fireEvent.click(screen.getByLabelText(/calculator allowed/i))
    fireEvent.click(screen.getByRole('radio', { name: /mix in past questions/i }))
    fireEvent.change(screen.getByLabelText(/describe the paper/i), {
      target: { value: 'Harder on vectors' }
    })
    fireEvent.click(screen.getByRole('button', { name: /write the paper/i }))
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Physics SL',
        paper: 'Paper 1',
        scope: 'full',
        topics: [],
        minutes: 45,
        calculator: true,
        mix: 'mixed',
        description: 'Harder on vectors'
      })
    )
  })

  it('suggests weak spots with a reason from his marks, and sends those topics', async () => {
    const onCreate = vi.fn()
    render(<NewPaperForm subjects={['Math AA HL']} onCreate={onCreate} onCancel={vi.fn()} />)
    await screen.findByText(/you lose the most marks on vectors and probability/i)
    expect(screen.getByText('Suggested')).toBeTruthy()
    expect((screen.getByRole('radio', { name: /weak spots/i }) as HTMLInputElement).checked).toBe(
      true
    )
    fireEvent.click(screen.getByRole('button', { name: /write the paper/i }))
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'weak', topics: ['Vectors', 'Probability'] })
    )
  })

  it('one topic is picked from the subject’s topics', async () => {
    const onCreate = vi.fn()
    render(<NewPaperForm subjects={['Math AA HL']} onCreate={onCreate} onCancel={vi.fn()} />)
    await screen.findByText(/you lose the most marks/i)
    fireEvent.click(screen.getByRole('radio', { name: /one topic/i }))
    const write = screen.getByRole('button', { name: /write the paper/i }) as HTMLButtonElement
    expect(write.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/^topic$/i), { target: { value: 'Calculus' } })
    fireEvent.click(write)
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'topic', topics: ['Calculus'] })
    )
  })

  it('needs a subject and a sensible time', () => {
    render(<NewPaperForm subjects={[]} onCreate={vi.fn()} onCancel={vi.fn()} />)
    expect(
      (screen.getByRole('button', { name: /write the paper/i }) as HTMLButtonElement).disabled
    ).toBe(true)
  })

  it('a gap opens on its own subject and topic, even with no past papers for it', async () => {
    render(
      <NewPaperForm
        subjects={['Math AA HL']}
        initial={{ subjectId: 'physics-sl', subjectName: 'Physics SL', topics: 'Kinematics' }}
        onCreate={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    expect((screen.getByLabelText(/subject/i) as HTMLInputElement).value).toBe('Physics SL')
    expect((screen.getByRole('radio', { name: /one topic/i }) as HTMLInputElement).checked).toBe(
      true
    )
    await waitFor(() =>
      expect((screen.getByLabelText(/^topic$/i) as HTMLInputElement).value).toBe('Kinematics')
    )
  })

  it('a double-click on Write the paper starts it once', async () => {
    let finish: () => void = () => undefined
    const onCreate = vi.fn(() => new Promise<void>((r) => (finish = r)))
    render(<NewPaperForm subjects={['Physics SL']} onCreate={onCreate} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/minutes/i), { target: { value: '45' } })
    const write = screen.getByRole('button', { name: /write the paper/i })
    fireEvent.click(write)
    fireEvent.click(write)
    expect(onCreate).toHaveBeenCalledTimes(1)
    finish()
  })

  it('counts to the exams from the date on his Mac, not the UTC date', async () => {
    // 12:00 on 16 December in Auckland is still 15 December in UTC.
    const zone = process.env.TZ
    process.env.TZ = 'Pacific/Auckland'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-15T23:00:00Z'))
    try {
      replies['today:get'] = { examDate: '2026-12-16', deadlines: [] }
      render(<NewPaperForm subjects={['Math AA HL']} onCreate={vi.fn()} onCancel={vi.fn()} />)
      expect(await screen.findByText(/your exams start in 0 days/i)).toBeTruthy()
    } finally {
      vi.useRealTimers()
      replies['today:get'] = { date: '2026-12-15', examDate: '', deadlines: [] }
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
  })
})

describe('NewPaperForm: the paper name (0.3.1)', () => {
  const name = (): string => (screen.getByLabelText(/^paper$/i) as HTMLInputElement).value
  it('is Paper 1 on the IB and a plain name elsewhere, and what he typed stays', async () => {
    render(<NewPaperForm subjects={[]} onCreate={vi.fn()} onCancel={vi.fn()} />)
    expect(name()).toBe('Paper 1')
    cleanup()
    const lc = (window as unknown as { lc: { invoke: ReturnType<typeof vi.fn> } }).lc
    lc.invoke.mockImplementation(async (c: string) =>
      c === 'profile:get' ? { ib: false } : (replies[c] ?? null)
    )
    render(<NewPaperForm subjects={[]} onCreate={vi.fn()} onCancel={vi.fn()} />)
    await waitFor(() => expect(name()).toBe('Practice paper'))
    fireEvent.change(screen.getByLabelText(/^paper$/i), { target: { value: '' } })
    expect(name()).toBe('')
  })
})
