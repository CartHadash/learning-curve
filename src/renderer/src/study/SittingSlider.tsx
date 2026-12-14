import type { JSX, KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Slider } from '../components/Slider'
import { SITTING_STOPS, nearestSitting, stopAt, stopPlace } from '../../../core/study/sitting'

const TRACK = 1000
const HOUR = stopPlace(SITTING_STOPS.indexOf(60))

/**
 * The sitting-time slider (run 3). It is not even: ten minutes to an hour, in fives, take three
 * quarters of the line, because that is where most sittings are; the last quarter reaches two
 * hours in quarter-hours. A small mark shows where the hour is.
 */
export function SittingSlider(props: {
  minutes: number
  onChange: (minutes: number) => void
  label: string
}): JSX.Element {
  const { t } = useTranslation()
  const index = SITTING_STOPS.indexOf(
    nearestSitting(props.minutes) as (typeof SITTING_STOPS)[number]
  )
  const pick = (i: number): void => {
    const next = SITTING_STOPS[Math.max(0, Math.min(SITTING_STOPS.length - 1, i))]
    if (next !== props.minutes) props.onChange(next)
  }
  // The line is measured in places, not minutes, so the arrow keys walk the stops themselves.
  const walk = (e: KeyboardEvent<HTMLInputElement>): void => {
    const to =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown'
        ? index - 1
        : e.key === 'ArrowRight' || e.key === 'ArrowUp'
          ? index + 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? SITTING_STOPS.length - 1
              : null
    if (to === null) return
    e.preventDefault()
    pick(to)
  }
  return (
    <span className="sitting-slider">
      <Slider
        aria-label={props.label}
        aria-valuetext={t('lesson.sitting.min', { n: SITTING_STOPS[index] })}
        min={0}
        max={TRACK}
        step={1}
        value={Math.round(stopPlace(index) * TRACK)}
        onChange={(e) => pick(stopAt(Number(e.target.value) / TRACK))}
        onKeyDown={walk}
      />
      <span className="sitting-marks" aria-hidden="true">
        <i style={{ left: '0%' }}>10</i>
        <i style={{ left: `${HOUR * 100}%` }}>{t('lesson.sitting.hour_short', { n: 1 })}</i>
        <i style={{ left: '100%' }}>{t('lesson.sitting.hour_short', { n: 2 })}</i>
      </span>
    </span>
  )
}
