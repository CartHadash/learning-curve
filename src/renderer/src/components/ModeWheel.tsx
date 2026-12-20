import { useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { AnimatePresence, motion, useAnimationControls } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { START_MODES, type StartMode } from '../../../core/lesson/lesson-options'
import { stepFeedback, useWheelStep } from './useWheelStep'

/** How far the word slides in or out of place, and how far it bumps at either end. */
const SLIDE = 12
const BUMP = 4
const SPRING = { type: 'spring', stiffness: 520, damping: 40 } as const

/**
 * The start box's mode, as one word (v0.3.0 design §1, "The switch"): Teach, Practice or Project.
 * Scrolling over it moves one step per gesture, up for the one before and down for the next (the
 * wheel gate absorbs a flick's momentum); it stops at the ends. Clicking moves to the next and
 * wraps round from the last, and the arrow keys step. Each step slides the word on a short spring,
 * clicks like a knob. The page never scrolls while the pointer is on the word.
 */
export function ModeWheel({
  value,
  onChange
}: {
  value: StartMode
  onChange: (mode: StartMode) => void
}): JSX.Element {
  const { t } = useTranslation()
  const box = useRef<HTMLSpanElement>(null)
  const bump = useAnimationControls()
  const index = START_MODES.indexOf(value)
  const name = (m: StartMode): string => t(`app.home.modes.${m}`)

  // Which way the word came from, so it slides in from the side it was scrolled toward. A change
  // from outside (a picked note) slides too.
  const [seen, setSeen] = useState({ index, dir: 1 })
  if (seen.index !== index) setSeen({ index, dir: index > seen.index ? 1 : -1 })

  const go = (to: number): void => {
    if (to === index) return
    stepFeedback()
    onChange(START_MODES[to])
  }
  /** One step in a direction; at an end it only bumps, with no sound. */
  const step = (dir: -1 | 1): void => {
    const to = index + dir
    if (to < 0 || to >= START_MODES.length) {
      void bump.start({ y: [0, dir * BUMP, 0], transition: { duration: 0.22 } })
      return
    }
    go(to)
  }

  useWheelStep(box, step)

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      step(e.key === 'ArrowUp' ? -1 : 1)
    }
  }

  return (
    <span
      ref={box}
      className="mode-switch mode-wheel"
      role="spinbutton"
      tabIndex={0}
      aria-label={t('app.home.mode_label')}
      aria-valuemin={1}
      aria-valuemax={START_MODES.length}
      aria-valuenow={index + 1}
      aria-valuetext={t('app.home.mode_value', {
        name: name(value),
        n: index + 1,
        total: START_MODES.length
      })}
      onClick={() => go((index + 1) % START_MODES.length)}
      onKeyDown={onKeyDown}
    >
      <motion.span className="mode-wheel-word" animate={bump}>
        <AnimatePresence initial={false} custom={seen.dir}>
          <motion.span
            key={value}
            className="mode-wheel-name"
            custom={seen.dir}
            variants={{
              in: (d: number) => ({ y: d * SLIDE, opacity: 0 }),
              shown: { y: 0, opacity: 1 },
              out: (d: number) => ({ y: -d * SLIDE, opacity: 0 })
            }}
            initial="in"
            animate="shown"
            exit="out"
            transition={SPRING}
          >
            {name(value)}
          </motion.span>
        </AnimatePresence>
      </motion.span>
    </span>
  )
}
