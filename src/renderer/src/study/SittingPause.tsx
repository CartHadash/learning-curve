import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { DEFAULT_SITTING, sittingFit } from '../../../core/study/sitting'
import { TimeGlass } from './TimeGlass'
import { SittingSlider } from './SittingSlider'
import { setSitting, useClock } from './clock'

/**
 * The pause between the knowledge check and the plan (sittings, 2026-12-15). The tutor waits
 * while he sets the time for this sitting, starting from the time already set, and one sentence
 * says whether the lesson fits it, from the tutor's rough estimate at the end of the probe. Go
 * makes the plan; it has focus, so one press of Return skips the choice.
 */
export function SittingPause(props: {
  /** The tutor's estimate of the minutes the lesson needs, if it gave one. */
  need?: number
  disabled: boolean
  onGo: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const { sitting } = useClock()
  const [chosen, setChosen] = useState<number | null>(null)
  const minutes = chosen ?? sitting?.minutes ?? sitting?.usual ?? DEFAULT_SITTING
  const used = Math.min(minutes * 60, sitting?.lessonSeconds ?? sitting?.usedSeconds ?? 0)
  const fit = sittingFit(props.need, minutes, used)
  const min = (n: number): string => t('lesson.sitting.min', { n })

  const go = (): void => {
    if (chosen !== null && chosen !== sitting?.minutes) setSitting(chosen)
    props.onGo()
  }

  return (
    <section className="sitting-pause" aria-labelledby="sitting-pause-title">
      <TimeGlass left={1 - used / (minutes * 60)} running={false} />
      <div className="sitting-pause-body">
        <div className="sitting-pop-head">
          <h2 className="pop-title" id="sitting-pause-title">
            {t('lesson.sitting_pause.title')}
          </h2>
          <b className="sitting-set">{min(minutes)}</b>
        </div>
        <SittingSlider label={t('lesson.sitting.slider')} minutes={minutes} onChange={setChosen} />
        <p className="sitting-pause-fit" aria-live="polite">
          {fit
            ? fit.fits
              ? t('lesson.sitting_pause.fits', { need: min(fit.need) })
              : t('lesson.sitting_pause.pauses', { need: min(fit.need), left: min(fit.left) })
            : t('lesson.sitting_pause.unknown')}
        </p>
        <button className="btn btn-primary" autoFocus disabled={props.disabled} onClick={go}>
          {t('lesson.sitting_pause.go')}
        </button>
      </div>
    </section>
  )
}
