// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { HomeCorner } from '../../src/renderer/src/home/HomeCorner'
import { FirstRunContext } from '../../src/renderer/src/first-run/FirstRunContext'
import type { WeekDay } from '../../src/core/home/week'
import type { DeadlineRow } from '../../src/shared/ipc'

afterEach(cleanup)

// Made-up data: a week from Monday 7 December 2026, today the Wednesday.
const week: WeekDay[] = ['07', '08', '09', '10', '11', '12', '13'].map((d, i) => ({
  day: `2026-12-${d}`,
  minutes: i < 3 ? 20 * (i + 1) : 0,
  answers: 0,
  sessions: i < 3 ? 1 : 0,
  newIdeas: 0,
  today: i === 2,
  future: i > 2
}))
const due = (d: string): DeadlineRow => ({
  key: 'own:1',
  title: 'Maths IA draft',
  due: d,
  source: 'own',
  ownId: 1,
  uid: null,
  subject: null
})
const mark = (): HTMLElement => screen.getByRole('button', { name: 'Your week' })
const panel = (): HTMLElement => screen.getByRole('dialog', { name: 'Your week' })

describe('HomeCorner (fix run B)', () => {
  it('is one small mark; a press opens one panel with the week, the review and the next deadline', () => {
    const onStart = vi.fn()
    const onDeadlines = vi.fn()
    render(
      <HomeCorner
        week={week}
        nextDue={due('2026-12-21')}
        today="2026-12-09"
        onDeadlines={onDeadlines}
        review={{ count: 3, minutes: 5, onStart }}
      />
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    // No caption and no count on the screen itself: the mark is an icon.
    expect(mark().textContent).toBe('')
    fireEvent.click(mark())
    expect(mark().getAttribute('aria-expanded')).toBe('true')
    expect(within(panel()).getByText('This week')).toBeTruthy()
    expect(within(panel()).getByText('3 fading ideas')).toBeTruthy()
    expect(within(panel()).getByText('Maths IA draft')).toBeTruthy()
    fireEvent.click(within(panel()).getByText('3 fading ideas'))
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(mark().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(mark())
    fireEvent.click(within(panel()).getByText('Maths IA draft'))
    expect(onDeadlines).toHaveBeenCalledTimes(1)
  })

  it('offers "Flip cards" beside the review when cards can be flipped', () => {
    const onFlip = vi.fn()
    render(
      <HomeCorner
        week={week}
        nextDue={null}
        today="2026-12-09"
        onDeadlines={vi.fn()}
        review={{ count: 1, minutes: 2, onStart: vi.fn(), onFlip }}
      />
    )
    fireEvent.click(mark())
    fireEvent.click(within(panel()).getByRole('button', { name: 'Flip cards' }))
    expect(onFlip).toHaveBeenCalledTimes(1)
  })

  it('lights its dot only while something waits: ideas to review, or a deadline today or tomorrow', () => {
    const show = (nextDue: DeadlineRow | null, count: number): boolean => {
      cleanup()
      render(
        <HomeCorner
          week={week}
          nextDue={nextDue}
          today="2026-12-09"
          onDeadlines={vi.fn()}
          review={{ count, minutes: 0, onStart: vi.fn() }}
        />
      )
      return mark().hasAttribute('data-waiting')
    }
    expect(show(null, 0)).toBe(false)
    expect(show(due('2026-12-21'), 0)).toBe(false)
    expect(show(due('2026-12-10'), 0)).toBe(true)
    expect(show(null, 2)).toBe(true)
  })

  it('is not there at all with nothing to show', () => {
    render(<HomeCorner week={null} nextDue={null} today="2026-12-09" onDeadlines={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('takes the focus when asked, coming back from a flashcard session', () => {
    render(
      <HomeCorner
        week={week}
        nextDue={null}
        today="2026-12-09"
        onDeadlines={vi.fn()}
        review={{ count: 1, minutes: 2, onStart: vi.fn(), onFlip: vi.fn(), focusFlip: true }}
      />
    )
    expect(document.activeElement).toBe(mark())
  })
})

describe('HomeCorner with study time off', () => {
  it('keeps the review and the next deadline, but no week and no minutes', () => {
    render(
      <FirstRunContext.Provider
        value={{
          deadlines: true,
          papers: true,
          boundaries: false,
          resume: true,
          corner: true,
          time: false,
          setTab: async () => undefined,
          startTour: () => undefined
        }}
      >
        <HomeCorner
          week={week}
          nextDue={due('2026-12-21')}
          today="2026-12-09"
          onDeadlines={() => undefined}
          review={{ count: 3, minutes: 5, onStart: () => undefined }}
        />
      </FirstRunContext.Provider>
    )
    fireEvent.click(mark())
    expect(within(panel()).queryByText('This week')).toBeNull()
    expect(within(panel()).queryByText(/min/)).toBeNull()
    expect(within(panel()).getByText('3 fading ideas')).toBeTruthy()
    expect(within(panel()).getByText('Maths IA draft')).toBeTruthy()
  })
})
