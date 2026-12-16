import { useContext, useRef, useState, type JSX } from 'react'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { useTranslation } from 'react-i18next'
import { Popover } from '../components/menu/Popover'
import { TimeGlass } from './TimeGlass'
import { SittingSlider } from './SittingSlider'
import { setSitting, useClock } from './clock'

/**
 * The time left in this sitting, at the top right of the lesson (run 3; its look from fix run
 * B): the minutes, and beside them the glass of colour. A press opens the time for this sitting,
 * on the uneven slider. When the time is up the glass tips once and then rests; it measures
 * nothing more until the next sitting. In a lesson it counts that lesson's own time, from where it
 * was when the lesson was last open (fix round 2026-12-13).
 */
export function SittingClock(): JSX.Element | null {
  const { t } = useTranslation()
  const { sitting, running } = useClock()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const { time } = useContext(FirstRunContext)

  if (!sitting || !time) return null
  const full = sitting.minutes * 60
  const used = Math.min(full, sitting.lessonSeconds ?? sitting.usedSeconds)
  const over = sitting.lessonSeconds === undefined ? sitting.over : used >= full
  const leftMin = Math.ceil((full - used) / 60)
  const min = (n: number): string => t('lesson.sitting.min', { n })
  return (
    <span className="sitting" data-over={over || undefined}>
      <button
        ref={button}
        className="lesson-top-btn sitting-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          over
            ? t('lesson.sitting.over')
            : t('lesson.sitting.label', { left: min(leftMin), set: min(sitting.minutes) })
        }
        title={over ? t('lesson.sitting.over') : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="sitting-left">{over ? min(0) : min(leftMin)}</span>
        <TimeGlass left={1 - used / full} running={running && !over} />
      </button>
      <Popover
        anchor={button}
        open={open}
        prefer="below"
        role="dialog"
        label={t('lesson.sitting.heading')}
        className="sitting-pop"
        onClose={() => setOpen(false)}
      >
        <div className="sitting-pop-head">
          <span className="pop-title">{t('lesson.sitting.heading')}</span>
          <b className="sitting-set">{min(sitting.minutes)}</b>
        </div>
        <SittingSlider
          label={t('lesson.sitting.slider')}
          minutes={sitting.minutes}
          onChange={(m) => setSitting(m)}
        />
        {sitting.minutes !== sitting.usual && (
          <button className="sitting-usual" onClick={() => setSitting(sitting.minutes, true)}>
            {t('lesson.sitting.make_usual')}
          </button>
        )}
      </Popover>
    </span>
  )
}
