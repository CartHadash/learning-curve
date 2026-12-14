// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ChainsView } from '../../src/renderer/src/graph/ChainsView'
import type { ChainSource } from '../../src/shared/ipc'

afterEach(cleanup)

const idea = (id: number, name: string | null, text: string): ChainSource['alone'][number] => ({
  id,
  name,
  text
})
const A = idea(1, 'A', 'Alpha statement about planes')
const B = idea(2, 'B', 'Beta statement about lines')
const C = idea(3, 'C', 'Gamma statement about $x^2$ points')
const D = idea(4, 'D', 'Delta statement about momentum')
const E = idea(5, 'E', 'Epsilon statement about energy')

const lessonOne: ChainSource = {
  key: 'session:one',
  label: 'Planes and lines',
  newest: '2026-12-03T10:00:00.000Z',
  ideas: 4,
  chains: [{ id: 1, premises: [A, B], conclusion: C, note: 'they meet' }],
  alone: [D]
}
const lessonTwo: ChainSource = {
  key: 'session:two',
  label: 'Energy',
  newest: '2026-12-04T10:00:00.000Z',
  ideas: 1,
  chains: [],
  alone: [E]
}

let data: ChainSource[]
beforeEach(() => {
  data = [lessonOne, lessonTwo]
  const invoke = vi.fn(async (channel: string) => (channel === 'graph:chains' ? data : undefined))
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

const props = (): Parameters<typeof ChainsView>[0] => ({
  onOpenIdea: vi.fn(),
  onPractise: vi.fn(),
  onReview: vi.fn(),
  onDelete: vi.fn(async () => undefined)
})

describe('ChainsView', () => {
  it('shows a lesson row with its idea count and its newest date, newest lesson first', async () => {
    render(<ChainsView {...props()} />)
    const rows = await screen.findAllByRole('row')
    const lessons = rows.filter((r) => r.classList.contains('ct-source'))
    expect(lessons.map((r) => within(r).getByRole('button').textContent)).toEqual([
      '▸Energy',
      '▸Planes and lines'
    ])
    const planes = lessons[1]
    expect(within(planes).getByText('4')).toBeTruthy()
    expect(planes.textContent).toMatch(/3 Dec/)
    expect(screen.getByText('1 trail · 5 ideas')).toBeTruthy()
  })

  it('expanding a lesson shows its chain as chips, and a chain shows its statements', async () => {
    const p = props()
    render(<ChainsView {...p} />)
    const lesson = await screen.findByRole('button', { name: /Planes and lines/ })
    expect(lesson.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(lesson)
    expect(lesson.getAttribute('aria-expanded')).toBe('true')
    const chain = screen.getByRole('button', { name: /A ∧ B ⟹ C/ })
    const chips = Array.from(chain.querySelectorAll('.ct-chip, .ct-op')).map((n) => n.textContent)
    expect(chips).toEqual(['A', '∧', 'B', '⟹', 'C'])
    expect(screen.getByText('they meet')).toBeTruthy()
    expect(screen.getByText('Delta statement about momentum')).toBeTruthy()
    expect(screen.queryByText('Alpha statement about planes')).toBeNull()
    fireEvent.click(chain)
    expect(screen.getByText('Alpha statement about planes')).toBeTruthy()
    fireEvent.click(screen.getByText('Beta statement about lines'))
    expect(p.onOpenIdea).toHaveBeenCalledWith(2)
  })

  it('search keeps the lesson and chain that match and hides unrelated lessons', async () => {
    render(<ChainsView {...props()} />)
    await screen.findByRole('button', { name: /Planes and lines/ })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search trails and ideas' }), {
      target: { value: 'beta' }
    })
    expect(screen.getByRole('button', { name: /Planes and lines/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /A ∧ B ⟹ C/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Energy/ })).toBeNull()
    expect(screen.queryByText('Delta statement about momentum')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(screen.getByText('Nothing matches that search.')).toBeTruthy()
  })

  it('sorts by a column and says so with aria-sort', async () => {
    render(<ChainsView {...props()} />)
    const order = (): string[] =>
      screen
        .getAllByRole('row')
        .filter((r) => r.classList.contains('ct-source'))
        .map((r) => r.querySelector('.ct-expand')!.textContent!.replace('▸', ''))
    await screen.findByRole('button', { name: /Planes and lines/ })
    const name = screen.getByRole('columnheader', { name: /Name/ })
    expect(name.getAttribute('aria-sort')).toBe('none')
    expect(screen.getByRole('columnheader', { name: /Date/ }).getAttribute('aria-sort')).toBe(
      'descending'
    )
    fireEvent.click(within(name).getByRole('button'))
    expect(name.getAttribute('aria-sort')).toBe('ascending')
    expect(order()).toEqual(['Energy', 'Planes and lines'])
    fireEvent.click(within(name).getByRole('button'))
    expect(order()).toEqual(['Planes and lines', 'Energy'])
    fireEvent.click(within(screen.getByRole('columnheader', { name: /Ideas/ })).getByRole('button'))
    expect(order()).toEqual(['Planes and lines', 'Energy'])
  })

  it('ticking a lesson ticks all its ideas; Practise, Review and Delete act on them', async () => {
    const p = props()
    render(<ChainsView {...p} />)
    await screen.findByRole('button', { name: /Planes and lines/ })
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Planes and lines' }))
    expect(screen.getByText('4 ideas selected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Practise' }))
    expect(p.onPractise).toHaveBeenCalledWith([1, 2, 3, 4])
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(p.onReview).toHaveBeenCalledWith([1, 2, 3, 4])
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByText('Delete 4 ideas from your graph?')).toBeTruthy()
    expect(p.onDelete).not.toHaveBeenCalled()
    data = [lessonTwo]
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(p.onDelete).toHaveBeenCalledWith([1, 2, 3, 4]))
    await waitFor(() => expect(screen.queryByText(/ideas selected/)).toBeNull())
    expect(screen.queryByRole('button', { name: /Planes and lines/ })).toBeNull()
  })

  it('a chain ticks its own ideas, and a lesson with part ticked is indeterminate', async () => {
    render(<ChainsView {...props()} />)
    fireEvent.click(await screen.findByRole('button', { name: /Planes and lines/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select A ∧ B ⟹ C' }))
    expect(screen.getByText('3 ideas selected')).toBeTruthy()
    const lesson = screen.getByRole('checkbox', { name: 'Select Planes and lines' })
    expect((lesson as HTMLInputElement).indeterminate).toBe(true)
    expect((lesson as HTMLInputElement).checked).toBe(false)
  })

  it('stops ticking at 12 ideas', async () => {
    const many = Array.from({ length: 13 }, (_, i) =>
      idea(100 + i, `N${i}`, `Statement number ${i}`)
    )
    data = [{ ...lessonTwo, ideas: 13, alone: many }]
    render(<ChainsView {...props()} />)
    fireEvent.click(await screen.findByRole('button', { name: /Energy/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    expect(
      (screen.getByRole('checkbox', { name: 'Select Energy' }) as HTMLInputElement).disabled
    ).toBe(true)
    for (let i = 0; i < 12; i++)
      fireEvent.click(screen.getByRole('checkbox', { name: `Select N${i}` }))
    expect(screen.getByText('12 ideas selected')).toBeTruthy()
    expect(
      (screen.getByRole('checkbox', { name: 'Select N12' }) as HTMLInputElement).disabled
    ).toBe(true)
    expect((screen.getByRole('checkbox', { name: 'Select N0' }) as HTMLInputElement).disabled).toBe(
      false
    )
  })

  it('says why practice could not start', async () => {
    const p = { ...props(), onPractise: vi.fn(async () => Promise.reject(new Error('No go.'))) }
    render(<ChainsView {...p} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Energy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Practise' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
  })

  it('Flashcards in the selection bar flips the ticked ideas', async () => {
    const p = { ...props(), onFlashcards: vi.fn() }
    render(<ChainsView {...p} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('button', { name: /Energy/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select E' }))
    const bar = screen.getByRole('region', { name: 'Select' })
    const names = within(bar)
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(names.indexOf('Flashcards')).toBe(names.indexOf('Review') + 1)
    fireEvent.click(within(bar).getByRole('button', { name: 'Flashcards' }))
    expect(p.onFlashcards).toHaveBeenCalledWith([5])
  })

  it('says why the flashcards could not start', async () => {
    const p = {
      ...props(),
      onFlashcards: vi.fn(async () => Promise.reject(new Error('No cards.')))
    }
    render(<ChainsView {...p} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Energy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Flashcards' }))
    expect((await screen.findByRole('alert')).textContent).toContain('No cards.')
  })

  it('starts with these ideas ticked, and can put focus on Flashcards', async () => {
    const p = { ...props(), onFlashcards: vi.fn() }
    render(<ChainsView {...p} initialTicked={[5, 1]} focusFlashcards />)
    const bar = await screen.findByRole('region', { name: 'Select' })
    expect(within(bar).getByText('2 ideas selected')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Done' }).getAttribute('aria-pressed')).toBe('true')
    await waitFor(() =>
      expect(document.activeElement).toBe(within(bar).getByRole('button', { name: 'Flashcards' }))
    )
  })

  it('says when there is no Flashcards button to focus', async () => {
    const onFocusSettled = vi.fn()
    render(
      <ChainsView
        {...props()}
        initialTicked={[99]}
        focusFlashcards
        onFocusSettled={onFocusSettled}
      />
    )
    await screen.findByRole('button', { name: /Energy/ })
    await waitFor(() => expect(onFocusSettled).toHaveBeenCalledWith(false))
    expect(onFocusSettled).toHaveBeenCalledTimes(1)
  })

  it('offers no Flashcards without onFlashcards', async () => {
    render(<ChainsView {...props()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Energy' }))
    expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Flashcards' })).toBeNull()
  })

  it('ideas without a lesson stay last, whatever the sort', async () => {
    data = [
      {
        ...lessonTwo,
        key: 'none',
        label: 'Ideas whose lesson is gone',
        newest: '2027-01-01T00:00:00Z'
      },
      lessonOne
    ]
    render(<ChainsView {...props()} />)
    await screen.findByRole('button', { name: /Planes and lines/ })
    const order = (): string[] =>
      screen
        .getAllByRole('row')
        .filter((r) => r.classList.contains('ct-source'))
        .map((r) => r.querySelector('.ct-expand')!.textContent!.replace('▸', ''))
    expect(order()).toEqual(['Planes and lines', 'Ideas whose lesson is gone'])
    fireEvent.click(screen.getByRole('button', { name: /^Date/ }))
    expect(order()).toEqual(['Planes and lines', 'Ideas whose lesson is gone'])
  })

  it('a search opens every chain that holds a match and marks the matching ideas', async () => {
    render(<ChainsView {...props()} />)
    await screen.findByRole('button', { name: /Planes and lines/ })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'gamma statement' } })
    const chain = screen.getByRole('button', { name: /A ∧ B ⟹ C/ })
    expect(chain.getAttribute('aria-expanded')).toBe('true')
    const text = screen.getByText(/Gamma statement about/)
    expect(text.closest('tr')!.classList.contains('ct-hit')).toBe(true)
    expect(
      screen.getByText('Alpha statement about planes').closest('tr')!.classList.contains('ct-hit')
    ).toBe(false)
  })

  it('with onlySource it shows just that lesson, open', async () => {
    render(<ChainsView {...props()} onlySource="session:two" />)
    const lesson = await screen.findByRole('button', { name: /Energy/ })
    expect(lesson.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Epsilon statement about energy')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Planes and lines/ })).toBeNull()
    fireEvent.click(lesson)
    expect(lesson.getAttribute('aria-expanded')).toBe('false')
  })

  it('counts one chain and one idea in the singular', async () => {
    data = [{ ...lessonOne, ideas: 1, chains: [{ ...lessonOne.chains[0] }], alone: [] }]
    render(<ChainsView {...props()} />)
    expect(await screen.findByText('1 trail · 1 idea')).toBeTruthy()
  })

  it('says so with a Retry button when the first load fails, and Retry loads again', async () => {
    let fail = true
    const invoke = vi.fn(async (channel: string) => {
      if (channel !== 'graph:chains') return undefined
      if (fail) throw new Error('database is locked')
      return data
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<ChainsView {...props()} />)
    expect(await screen.findByText(/Your trails could not be loaded/)).toBeTruthy()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: /Planes and lines/ })).toBeTruthy()
    expect(screen.queryByText(/Your trails could not be loaded/)).toBeNull()
  })

  it('shows the empty line when there is nothing yet', async () => {
    data = []
    render(<ChainsView {...props()} />)
    expect(
      await screen.findByText('Your trails appear here once a lesson has taught you something.')
    ).toBeTruthy()
  })
})
