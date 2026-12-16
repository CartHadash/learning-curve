import { useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { LessonTopBar } from '../lesson/LessonTopBar'
import { TeacherText } from '../lesson/TeacherText'
import { CheckCard } from '../lesson/CheckCard'
import { Composer } from '../lesson/Composer'
import { LessonOptionsPicker } from '../components/LessonOptionsPicker'
import { DEFAULT_LESSON_OPTIONS } from '../../../core/lesson/lesson-options'
import { DEFAULT_LESSON_SIZE } from '../../../core/lesson/lesson-size'
import { exampleLesson } from './examples'
import { useAnchorBox } from './useAnchorBox'
import { useStageMotion } from './useStageMotion'
import './tour.css'

/** How long after the checks stop begins the example confidence appears, as if just chosen. */
export const CONFIDENCE_DELAY = 450
/** The confidence the example learner gives. */
const EXAMPLE_CONFIDENCE = 70

const nothing = (): void => undefined

/**
 * The tour's lesson stage (first-time experience design 2026-12-05, "The stages"): the real
 * lesson parts (top bar with its plan tree, teacher text, a check card with its confidence row)
 * laid out as the lesson screen lays them out, with fixed example content. Nothing on it can be
 * clicked or typed into, and it makes no call to the app.
 */
export function LessonStage({
  confidenceShown = false,
  motion
}: {
  /** The checks stop: the example confidence shows, CONFIDENCE_DELAY ms later with motion. */
  confidenceShown?: boolean
  /** Whether things may move; absent, follows the system's reduced motion setting. */
  motion?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const lesson = exampleLesson(t)
  const moving = useStageMotion(motion)
  // Whether the delay has passed since the checks stop began; reset whenever the stop changes.
  const [arrived, setArrived] = useState(false)
  const [shownBefore, setShownBefore] = useState(confidenceShown)
  if (shownBefore !== confidenceShown) {
    setShownBefore(confidenceShown)
    setArrived(false)
  }
  useEffect(() => {
    if (!confidenceShown || !moving) return
    const timer = window.setTimeout(() => setArrived(true), CONFIDENCE_DELAY)
    return () => clearTimeout(timer)
  }, [confidenceShown, moving])
  const confidence = confidenceShown && (arrived || !moving) ? EXAMPLE_CONFIDENCE : null

  const header = useRef<HTMLElement>(null)
  const steps = useAnchorBox(header, (h) => h.querySelector('.lesson-tree'))
  const current = lesson.plan.findIndex((p) => p.status === 'current')

  return (
    <div
      className="content wide tour-stage"
      data-tour-stage="lesson"
      data-motion={moving ? undefined : 'off'}
      aria-hidden="true"
      inert
    >
      <div className="lesson lesson-steps lesson-focus" data-size={DEFAULT_LESSON_SIZE}>
        <div className="lesson-main">
          <header className="lesson-header tour-anchor-host" ref={header}>
            <LessonTopBar title={lesson.title} plan={lesson.plan} phase="teaching" colour={null} />
            <span
              className="tour-anchor"
              data-tour="steps"
              style={(steps ?? undefined) as CSSProperties | undefined}
            />
          </header>

          <div className="lesson-column">
            <p className="tour-example-label">{t('app.tour.example_label')}</p>
            <div className="past-steps">
              {[
                t('lesson.view.finding_out'),
                ...lesson.plan.slice(0, current).map((p, i) => `${i + 1}. ${p.title}`)
              ].map((line) => (
                <StepLine key={line} line={line} done />
              ))}
            </div>
            <div className="lesson-step">
              <h2 className="step-title">{lesson.plan[current].title}</h2>
              <section className="lesson-block" data-role="teacher">
                <TeacherText markdown={lesson.text} />
                <div data-tour="check">
                  <CheckCard
                    check={lesson.check}
                    onSubmit={nothing}
                    presetConfidence={confidence}
                  />
                </div>
              </section>
            </div>
            <div className="past-steps">
              {lesson.plan.slice(current + 1).map((p, i) => (
                <StepLine key={p.id} line={`${current + i + 2}. ${p.title}`} done={false} />
              ))}
            </div>
          </div>

          <Composer
            running={false}
            queued={0}
            onSend={nothing}
            onStop={nothing}
            placeholder={t('lesson.view.ask_placeholder')}
            more={
              <LessonOptionsPicker
                value={DEFAULT_LESSON_OPTIONS}
                onChange={nothing}
                placement="above"
                usage={false}
              />
            }
          />
        </div>
      </div>
    </div>
  )
}

/** One folded step line, as the lesson draws its done and upcoming steps. */
function StepLine({ line, done }: { line: string; done: boolean }): JSX.Element {
  return (
    <div className="past-step">
      <button className="past-step-line" tabIndex={-1}>
        <span className="past-tick" data-done={done || undefined} aria-hidden="true">
          {done ? '✓' : '·'}
        </span>
        {line}
      </button>
    </div>
  )
}
