// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { WeekPiles } from '../../src/renderer/src/home/WeekPiles'
import { makeI18n } from '../../src/shared/i18n'
import { BAR, barHeight, type WeekDay } from '../../src/core/home/week'
import { notePour, takePour } from '../../src/renderer/src/home/pour'

afterEach(cleanup)

// Made-up data: a Thursday, with study every day so far. Each session had three answers.
const day = (
  d: string,
  sessions: number,
  newIdeas: number,
  rest: Partial<WeekDay> = {}
): WeekDay => ({
  day: d,
  sessions,
  answers: sessions * 3,
  minutes: sessions * 20,
  newIdeas,
  future: false,
  today: false,
  ...rest
})
const WEEK: WeekDay[] = [
  day('2026-11-30', 2, 5),
  day('2026-12-01', 1, 3),
  day('2026-12-02', 1, 1),
  day('2026-12-03', 2, 4, { today: true }),
  day('2026-12-04', 0, 0, { future: true }),
  day('2026-12-05', 0, 0, { future: true }),
  day('2026-12-06', 0, 0, { future: true })
]

const piles = (): HTMLElement[] => within(screen.getByRole('list')).getAllByRole('listitem')

describe('WeekPiles (the week as small bars under the box, start screen build 2026-12-12)', () => {
  it('shows Monday to Sunday, today marked, the days to come faint', () => {
    render(<WeekPiles days={WEEK} />)
    const all = piles()
    expect(all).toHaveLength(7)
    expect(all.map((d) => d.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(all[3].getAttribute('aria-current')).toBe('date')
    expect(all.filter((d) => d.hasAttribute('data-future'))).toHaveLength(3)
    expect(all.filter((d) => d.hasAttribute('data-on'))).toHaveLength(4)
  })

  it('totals the week', () => {
    render(<WeekPiles days={WEEK} />)
    expect(screen.getByText('2 h · 6 sessions · 13 new ideas')).toBeTruthy()
  })

  it('a day he studied tells its own numbers on hover or focus', () => {
    render(<WeekPiles days={WEEK} />)
    fireEvent.mouseEnter(piles()[1])
    expect(screen.getByRole('tooltip').textContent).toBe('Tue · 20 min · 1 session · 3 new ideas')
    fireEvent.mouseLeave(piles()[1])
    fireEvent.focus(piles()[3].querySelector('[tabindex]')!)
    expect(screen.getByRole('tooltip').textContent).toBe(
      'Today · 40 min · 2 sessions · 4 new ideas'
    )
  })

  it('a day still to come says nothing', () => {
    render(<WeekPiles days={WEEK} />)
    fireEvent.mouseEnter(piles()[5])
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('a day without study says so', () => {
    const quiet = WEEK.map((d, i) =>
      i === 2 ? { ...d, sessions: 0, answers: 0, newIdeas: 0, minutes: 0 } : d
    )
    render(<WeekPiles days={quiet} />)
    fireEvent.mouseEnter(piles()[2])
    expect(screen.getByRole('tooltip').textContent).toBe('Wed · No study')
  })

  it('names the days in Russian, and never talks of streaks', () => {
    render(
      <I18nextProvider i18n={makeI18n('ru')}>
        <WeekPiles days={WEEK} />
      </I18nextProvider>
    )
    const all = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(all[0].textContent).toBe('пн')
    expect(screen.getByText('2 ч · 6 занятий · 13 новых идей')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/streak|серия|подряд/i)
  })

  it('an empty week shows no total', () => {
    render(<WeekPiles days={WEEK.map((d) => ({ ...d, sessions: 0, answers: 0, newIdeas: 0 }))} />)
    expect(screen.queryByText(/days ·/)).toBeNull()
  })
  it('is a single Tab stop, and the arrow keys walk the days', () => {
    render(<WeekPiles days={WEEK} />)
    const stops = document.querySelectorAll<HTMLElement>('.week-pile[tabindex="0"]')
    expect(stops).toHaveLength(1)
    // Today is the stop.
    expect(stops[0].closest('li')).toBe(piles()[3])
    stops[0].focus()
    fireEvent.keyDown(stops[0], { key: 'ArrowLeft' })
    expect(document.activeElement?.closest('li')).toBe(piles()[2])
    expect(screen.getByRole('tooltip').textContent).toBe('Wed · 20 min · 1 session · 1 new idea')
    // The stop moves with him, so Tab brings him back to the same day.
    expect(document.querySelectorAll('.week-pile[tabindex="0"]')).toHaveLength(1)
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement?.closest('li')).toBe(piles()[0])
  })

  it('a bar is as tall as the day was busy; a day off and a day to come are marked, with no sand', () => {
    const quiet = WEEK.map((d, i) =>
      i === 2 ? { ...d, sessions: 0, answers: 0, newIdeas: 0, minutes: 0 } : d
    )
    render(<WeekPiles days={quiet} />)
    const h = (li: HTMLElement): number =>
      Number(li.querySelector<HTMLElement>('.week-pile')!.style.getPropertyValue('--h'))
    const all = piles()
    // Monday (40 minutes) is taller than Tuesday (20); a quiet day and a day to come are level.
    expect(h(all[0])).toBe(BAR.base + (BAR.hour - BAR.base) * (40 / 60))
    expect(h(all[1])).toBe(BAR.base + (BAR.hour - BAR.base) * (20 / 60))
    expect(h(all[2])).toBe(BAR.empty)
    expect(h(all[5])).toBe(BAR.empty)
    // The stylesheet tells the three apart: a bar, a dot for a day off, a slot for a day to come.
    expect(all[0].hasAttribute('data-on')).toBe(true)
    expect(all[2].hasAttribute('data-on')).toBe(false)
    expect(all[2].hasAttribute('data-future')).toBe(false)
    expect(all[5].hasAttribute('data-future')).toBe(true)
    // His call on 2026-12-12: the week is bars, not sand.
    expect(document.querySelector('.week-piles .sand')).toBeNull()
    expect(all[0].querySelector('.week-pile')!.getAttribute('aria-label')).toBe(
      'Mon · 40 min · 2 sessions · 5 new ideas'
    )
  })

  it('is named by its own "This week", once', () => {
    render(<WeekPiles days={WEEK} />)
    expect(screen.getAllByText('This week')).toHaveLength(1)
    const list = screen.getByRole('list', { name: 'This week' })
    expect(list.hasAttribute('aria-label')).toBe(false)
  })
})

describe('WeekPiles: a finished lesson pours into today (new look, batch 5)', () => {
  const todayPile = (): HTMLElement =>
    piles()
      .find((li) => li.getAttribute('aria-current') === 'date')!
      .querySelector<HTMLElement>('.week-pile')!

  it("after a lesson finishes, today's pile grows once to its height", () => {
    notePour()
    render(<WeekPiles days={WEEK} />)
    const pile = todayPile()
    // It ends at its real height, marked as pouring so the growth takes its time.
    expect(pile.style.getPropertyValue('--h')).toBe(String(barHeight(WEEK[3])))
    expect(pile.dataset.pour).toBe('')
    fireEvent.transitionEnd(pile)
    expect(pile.dataset.pour).toBeUndefined()
    // The note is taken: drawing the piles again pours nothing.
    expect(takePour()).toBe(false)
    cleanup()
    render(<WeekPiles days={WEEK} />)
    expect(todayPile().dataset.pour).toBeUndefined()
  })

  it('with no lesson just finished, nothing pours', () => {
    takePour()
    render(<WeekPiles days={WEEK} />)
    expect(todayPile().dataset.pour).toBeUndefined()
    expect(piles().some((li) => li.querySelector('[data-pour]'))).toBe(false)
  })
})
