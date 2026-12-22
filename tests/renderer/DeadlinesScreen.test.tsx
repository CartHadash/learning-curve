// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DeadlinesScreen } from '../../src/renderer/src/deadlines/DeadlinesScreen'
import type { DeadlineRow } from '../../src/shared/ipc'
import { subjectsList } from './subjects-fixtures'
import { localDate } from '../../src/core/common/dates'

afterEach(cleanup)

// Made-up deadlines.
const today = localDate()
const inDays = (n: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return localDate(d)
}
const MATHS = {
  id: 'math-aa-hl',
  name: 'Mathematics: analysis and approaches HL',
  colour: '#A78BFA'
}
const rows = (): DeadlineRow[] => [
  {
    key: 'own:1',
    title: 'Maths IA draft',
    due: today,
    source: 'own',
    ownId: 1,
    uid: null,
    subject: MATHS
  },
  {
    key: 'toddle:t1',
    title: 'Physics lab report',
    due: inDays(3),
    source: 'toddle',
    ownId: null,
    uid: 't1',
    subject: null
  }
]

const mount = (list: DeadlineRow[] = rows(), fail?: string): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) => {
    if (fail && channel === 'deadlines:add')
      throw new Error(`Error invoking remote method 'deadlines:add': Error: ${fail}`)
    switch (channel) {
      case 'deadlines:list':
        return list
      case 'deadlines:add':
      case 'deadlines:update':
      case 'deadlines:remove':
      case 'deadlines:hide':
        return list.slice(1)
      case 'deadlines:unhide':
      case 'deadlines:set-subject':
        return list
      case 'subjects:list':
        return subjectsList()
      case 'countdown:fading':
        return {
          'math-aa-hl': [
            { id: 11, text: 'chain rule' },
            { id: 12, text: 'product rule' }
          ]
        }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

type Fn = (...args: unknown[]) => void
const props = (): {
  onStartLesson: Mock<Fn>
  onOpenSettings: Mock<Fn>
  onReview: Mock<Fn>
} => ({
  onStartLesson: vi.fn<Fn>(),
  onOpenSettings: vi.fn<Fn>(),
  onReview: vi.fn<Fn>()
})

describe('DeadlinesScreen', () => {
  it('lists deadlines soonest first with their day, subject and source', async () => {
    mount()
    render(<DeadlinesScreen {...props()} />)
    const items = await screen.findAllByRole('listitem')
    expect(items.map((li) => within(li).getByText(/IA draft|lab report/).textContent)).toEqual([
      'Maths IA draft',
      'Physics lab report'
    ])
    expect(within(items[0]).getByText('today')).toBeTruthy()
    expect(
      within(items[0]).getByText('Mathematics: analysis and approaches HL', { selector: 'span' })
    ).toBeTruthy()
    expect(within(items[1]).getByText('Toddle')).toBeTruthy()
    expect(within(items[0]).queryByText('Toddle')).toBeNull()
  })

  it('adds a deadline from the folding form', async () => {
    const invoke = mount()
    render(<DeadlinesScreen {...props()} />)
    fireEvent.click(await screen.findByRole('button', { name: '+ Add deadline' }))
    fireEvent.change(screen.getByLabelText('What’s due'), { target: { value: 'Essay plan' } })
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: inDays(5) } })
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'math-aa-hl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('deadlines:add', {
        title: 'Essay plan',
        due: inDays(5),
        subjectId: 'math-aa-hl'
      })
    )
    await waitFor(() => expect(screen.queryByText('Maths IA draft')).toBeNull())
  })

  it('shows what the service refused in the form', async () => {
    mount(rows(), 'Choose today or a later day.')
    render(<DeadlinesScreen {...props()} />)
    fireEvent.click(await screen.findByRole('button', { name: '+ Add deadline' }))
    fireEvent.change(screen.getByLabelText('What’s due'), { target: { value: 'Essay' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Choose today or a later day.')).toBeTruthy()
  })

  it('edits and deletes his own, hides a Toddle one, and starts a lesson on any', async () => {
    const invoke = mount()
    const p = props()
    render(<DeadlinesScreen {...p} />)
    const [mine, toddle] = await screen.findAllByRole('listitem')
    fireEvent.click(within(mine).getByRole('button', { name: 'Edit Maths IA draft' }))
    const title = screen.getByLabelText('What’s due') as HTMLInputElement
    expect(title.value).toBe('Maths IA draft')
    fireEvent.change(title, { target: { value: 'Maths IA final' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('deadlines:update', {
        id: 1,
        title: 'Maths IA final',
        due: today,
        subjectId: 'math-aa-hl'
      })
    )
    fireEvent.click(
      within(toddle).getByRole('button', { name: 'Start a lesson on Physics lab report' })
    )
    expect(p.onStartLesson).toHaveBeenCalledWith('Physics lab report')
    fireEvent.click(
      within(toddle).getByRole('button', { name: 'Not a deadline: Physics lab report' })
    )
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('deadlines:hide', { uid: 't1' }))
    // A mis-click is one Undo away.
    expect(await screen.findByText(/Physics lab report is hidden/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('deadlines:unhide', { uid: 't1' }))
    await waitFor(() => expect(screen.queryByText(/is hidden/)).toBeNull())
  })

  it('deletes his own deadline', async () => {
    const invoke = mount()
    render(<DeadlinesScreen {...props()} />)
    const [mine] = await screen.findAllByRole('listitem')
    fireEvent.click(within(mine).getByRole('button', { name: 'Delete Maths IA draft' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('deadlines:remove', { id: 1 }))
  })

  it('with nothing due, says how to get deadlines in', async () => {
    mount([])
    const p = props()
    render(<DeadlinesScreen {...p} />)
    expect(
      await screen.findByText(
        'Nothing due. Connect Toddle in Settings › Deadlines, or add a deadline here.'
      )
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(p.onOpenSettings).toHaveBeenCalled()
  })
})

describe('DeadlinesScreen: exam countdown', () => {
  it('counts down to a subject deadline and offers its fading ideas for review', async () => {
    const later = [{ ...rows()[0], due: inDays(41) }, rows()[1]]
    mount(later)
    const p = props()
    render(<DeadlinesScreen {...p} />)
    expect(await screen.findByText('in 41 days')).toBeTruthy()
    expect(screen.getByText(/2 fading ideas/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /review them/i }))
    expect(p.onReview).toHaveBeenCalledWith([11, 12])
  })
})
describe('choosing a subject on the list (2026-12-07)', () => {
  it('every deadline, Toddle ones too, has a subject menu that saves at once', async () => {
    const invoke = mount()
    render(<DeadlinesScreen {...props()} />)
    const lab = await screen.findByRole('combobox', { name: 'Subject of Physics lab report' })
    expect((lab as HTMLSelectElement).value).toBe('')
    expect(within(lab).getByRole('option', { name: 'No subject' })).toBeTruthy()
    fireEvent.change(lab, { target: { value: 'math-aa-hl' } })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('deadlines:set-subject', {
        key: 'toddle:t1',
        subjectId: 'math-aa-hl'
      })
    )
    const ia = screen.getByRole('combobox', { name: 'Subject of Maths IA draft' })
    expect((ia as HTMLSelectElement).value).toBe('math-aa-hl')
    fireEvent.change(ia, { target: { value: '' } })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('deadlines:set-subject', {
        key: 'own:1',
        subjectId: null
      })
    )
  })
})

describe('DeadlinesScreen: a day later (0.3.1)', () => {
  it('loads again on coming back to the window, and when midnight passes', async () => {
    const invoke = mount()
    render(<DeadlinesScreen onStartLesson={vi.fn()} onOpenSettings={vi.fn()} />)
    await screen.findByText('Maths IA draft')
    const loads = (): number => invoke.mock.calls.filter(([c]) => c === 'deadlines:list').length
    const n = loads()
    fireEvent(window, new Event('focus'))
    expect(loads()).toBe(n + 1)
    cleanup()
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 11, 22, 23, 59, 30))
      const later = mount()
      render(<DeadlinesScreen onStartLesson={vi.fn()} onOpenSettings={vi.fn()} />)
      const count = (): number => later.mock.calls.filter(([c]) => c === 'deadlines:list').length
      expect(count()).toBe(1)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(count()).toBe(2)
      await vi.advanceTimersByTimeAsync(120_000)
      expect(count()).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
