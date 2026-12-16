import { useContext, useEffect, useRef, useState, type JSX } from 'react'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { DeadlineRow } from '../../../shared/ipc'
import type { WeekDay } from '../../../core/home/week'
import { whenLabel } from '../../../core/today/deadlines'
import { countdownLabel, daysUntil } from '../../../core/today/countdown'
import { useLocale } from '../app/language'
import { Glyph } from '../components/icons'
import { Popover } from '../components/menu/Popover'
import { WeekPiles } from './WeekPiles'
import './home.css'

/** The ideas that are fading, and the ways into them. */
export interface HomeReview {
  count: number
  minutes: number
  onStart: () => void
  /** Flips the fading ideas' flashcards; with it, the panel also offers "Flip cards". */
  onFlip?: () => void
  /** Coming back from a flashcard session: the mark takes the focus. */
  focusFlip?: boolean
}

/**
 * The start screen's corner (fix run B, 2026-12-13): one small mark at the bottom left of the
 * window. A press opens one panel with his week, the ideas that are fading and the next deadline.
 * None of that is on the screen itself, where the box is the one thing to look at. The mark's dot
 * is lit while something waits: ideas to review, or a deadline today or tomorrow. With nothing to
 * show at all there is no mark.
 */
export function HomeCorner(props: {
  week?: WeekDay[] | null
  studying?: boolean
  nextDue: DeadlineRow | null
  today: string
  onDeadlines: () => void
  review?: HomeReview
  /** The first-time tour is on this screen: the mark waits. */
  inert?: boolean
}): JSX.Element | null {
  const { t } = useTranslation()
  const locale = useLocale()
  const { review, nextDue } = props
  const [open, setOpen] = useState(false)
  const mark = useRef<HTMLButtonElement>(null)
  const focusMark = !!review?.focusFlip
  useEffect(() => {
    if (focusMark) mark.current?.focus()
  }, [focusMark])

  // With study time off (Settings › General) the week and every minute leave the panel.
  const { time } = useContext(FirstRunContext)
  const week = time && Array.isArray(props.week) && props.week.length === 7 ? props.week : null
  const fading = review && review.count > 0 ? review : null
  if (!week && !fading && !nextDue) return null
  const waiting = !!fading || (!!nextDue && daysUntil(nextDue.due, props.today) <= 1)
  const label = t('home.corner.label')
  /** A row was pressed: the panel goes, then the row's own way. */
  const go = (then: () => void) => (): void => {
    setOpen(false)
    then()
  }

  // On the window itself, not inside the page: the page moves as it arrives, the corner does not.
  return createPortal(
    <>
      <button
        ref={mark}
        type="button"
        className="home-mark"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-waiting={waiting || undefined}
        inert={props.inert || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Glyph name="week" size={18} on={waiting} />
      </button>
      <Popover
        anchor={mark}
        open={open}
        prefer="above"
        role="dialog"
        label={label}
        className="home-pop"
        onClose={() => setOpen(false)}
      >
        {week && <WeekPiles days={week} studying={props.studying} />}
        {(fading || nextDue) && (
          <div className="home-rows">
            {fading && (
              <div className="home-row">
                <button type="button" className="home-line" onClick={go(fading.onStart)}>
                  <span className="home-key">{t('app.home_lines.review')}</span>
                  <span className="home-rest">
                    <span className="home-what">
                      {t('app.home_lines.fading_ideas', { count: fading.count })}
                    </span>
                    {time && (
                      <span className="home-when">
                        {t('app.home_lines.about_minutes', { minutes: fading.minutes })}
                      </span>
                    )}
                  </span>
                </button>
                {fading.onFlip && (
                  <button
                    type="button"
                    className="btn btn-quiet btn-small home-flip"
                    onClick={go(fading.onFlip)}
                  >
                    {t('app.home_lines.flip_cards')}
                  </button>
                )}
              </div>
            )}
            {nextDue && (
              <button type="button" className="home-line" onClick={go(props.onDeadlines)}>
                <span className="home-key">{t('app.home_lines.next_due')}</span>
                <span className="home-rest">
                  <span className="home-what">{nextDue.title}</span>
                  <span className="home-when">
                    · {whenLabel(nextDue.due, props.today, t, locale)}
                    {daysUntil(nextDue.due, props.today) >= 7 &&
                      ` · ${countdownLabel(nextDue.due, props.today, t)}`}
                  </span>
                </span>
              </button>
            )}
          </div>
        )}
      </Popover>
    </>,
    document.body
  )
}
