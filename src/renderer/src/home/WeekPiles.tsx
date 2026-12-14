import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { BAR, barHeight, weekTotals, type WeekDay } from '../../../core/home/week'
import { takePour } from './pour'
import { useLocale } from '../app/language'
import './home.css'

/**
 * "This week" under the box on the start screen (start screen build 2026-12-12): seven small
 * bars, Monday to Sunday. A day's bar grows with the minutes he studied that day (the study
 * clock, run 3), up to a faint line at one hour and a little past it. Today's has a cap in the dot
 * colour, which breathes while he is studying; a day off is a small dot and a day to come an empty
 * slot. Hovering or focusing a day tells it, and the week's total sits beside the bars. No
 * streaks: a quiet day is just a quiet day. A day from before the clock tells its answers.
 */
export function WeekPiles(props: { days: WeekDay[]; studying?: boolean }): JSX.Element {
  const { t } = useTranslation()
  const locale = useLocale()
  const labelId = useId()
  const [active, setActive] = useState<number | null>(null)
  // The one pile Tab lands on (today, until he walks the week with the arrow keys).
  const [stop, setStop] = useState<number | null>(null)
  const today = props.days.findIndex((d) => d.today)
  const tabStop = stop ?? (today >= 0 ? today : 0)
  const piles = useRef(new Map<number, HTMLElement>())

  // He just finished a lesson: today's pile starts low and grows once, as the lesson pours in
  // (new look, batch 5). The height's own transition does the growing; none under Reduce Motion.
  useLayoutEffect(() => {
    const pile = piles.current.get(today)
    if (!pile || !takePour()) return
    const full = pile.style.getPropertyValue('--h')
    if (Number(full) <= BAR.base) return
    pile.style.setProperty('--h', String(BAR.base))
    pile.dataset.pour = ''
    // Read the low height once, so the change back to the full one is a move, not a jump.
    void pile.offsetHeight
    pile.style.setProperty('--h', full)
    const done = (): void => {
      delete pile.dataset.pour
    }
    pile.addEventListener('transitionend', done, { once: true })
    return () => pile.removeEventListener('transitionend', done)
    // Once, when the piles are first drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const weekday = (day: string): string => {
    const [y, m, d] = day.split('-').map(Number)
    return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(y, m - 1, d))
  }

  const total = weekTotals(props.days)
  /** Time studied, or (a day from before the study clock) the answers given. */
  const amount = (minutes: number, answers: number): string => {
    if (!minutes) return t('home.week.answers', { count: answers })
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    if (!h) return t('home.week.minutes', { m })
    return m ? t('home.week.hours', { h, m }) : t('home.week.hours_even', { h })
  }
  const line = (d: WeekDay): string => {
    const day = d.today ? t('home.week.today') : weekday(d.day)
    if (!d.sessions && !d.answers && !d.newIdeas && !d.minutes)
      return t('home.week.day_nothing', { day })
    return t('home.week.day', {
      day,
      amount: amount(d.minutes, d.answers),
      sessions: t('home.week.sessions', { count: d.sessions }),
      ideas: t('home.week.ideas', { count: d.newIdeas })
    })
  }

  /** Left and right walk the week; Home and End jump to its ends. */
  const walk = (e: React.KeyboardEvent, from: number): void => {
    const last = props.days.length - 1
    const to =
      e.key === 'ArrowLeft' || e.key === 'ArrowUp'
        ? Math.max(0, from - 1)
        : e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? Math.min(last, from + 1)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null
    if (to === null) return
    e.preventDefault()
    setStop(to)
    piles.current.get(to)?.focus()
  }

  const shown = active !== null && !props.days[active]?.future ? active : null
  const mark = (i: number, on: boolean): void => setActive((a) => (on ? i : a === i ? null : a))

  return (
    <div className="week-piles">
      <div className="week-row">
        <span id={labelId} className="home-key">
          {t('home.week.label')}
        </span>
        <div className="week">
          <ol
            className="week-days"
            aria-labelledby={labelId}
            data-live={props.studying || undefined}
            style={{ '--hour': BAR.hour } as CSSProperties}
          >
            <li className="week-hour" aria-hidden="true">
              {t('home.week.hour_line')}
            </li>
            {props.days.map((d, i) => {
              const on = barHeight(d) > barHeight({ ...d, future: true })
              return (
                <li
                  key={d.day}
                  className="week-day"
                  aria-current={d.today ? 'date' : undefined}
                  data-future={d.future || undefined}
                  data-on={on || undefined}
                  onMouseEnter={() => mark(i, true)}
                  onMouseLeave={() => mark(i, false)}
                >
                  <span
                    ref={(el) => {
                      if (el) piles.current.set(i, el)
                      else piles.current.delete(i)
                    }}
                    className="week-pile"
                    style={{ '--h': barHeight(d) } as CSSProperties}
                    tabIndex={i === tabStop ? 0 : -1}
                    onKeyDown={(e) => walk(e, i)}
                    role="img"
                    aria-label={d.future ? weekday(d.day) : line(d)}
                    onFocus={() => mark(i, true)}
                    onBlur={() => mark(i, false)}
                  ></span>
                  <span className="week-name" aria-hidden="true">
                    {weekday(d.day)}
                  </span>
                </li>
              )
            })}
          </ol>
          {shown !== null && (
            <div className="week-tip" role="tooltip">
              {line(props.days[shown])}
            </div>
          )}
        </div>
      </div>
      {/* An empty week says nothing rather than "0 days"; no pressure. */}
      {(total.sessions > 0 || total.newIdeas > 0 || total.minutes > 0) && (
        <span className="week-sum">
          {t('home.week.total', {
            amount: amount(total.minutes, total.answers),
            sessions: t('home.week.sessions', { count: total.sessions }),
            ideas: t('home.week.ideas', { count: total.newIdeas })
          })}
        </span>
      )}
    </div>
  )
}
