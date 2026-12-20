import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useDictation } from './useDictation'
import { addBox, pickBox, useBoxInUse } from './boxInUse'
import { playSound } from '../sound/useSound'

interface DotProps {
  text: string
  onText: (text: string) => void
  /** The box has no row of buttons: the dot rests in its bottom right corner. */
  corner?: boolean
}

/** The pointer is felt from this far (px), and the dot leans this far toward it at most. */
const NEAR = 150
const LEAN = 3.2

const still = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The dictation dot (run 4): the dot of the logo's l, living in a message box. Press it and
 * speak; the words appear in the box as he says them. It sits inside the box, or travels slowly
 * around the box's edge (his choice in Settings). Put it inside the box it writes into; that box
 * must be `position: relative`.
 *
 * It is alive (fix run B): it breathes at rest, leans toward a pointer that comes near, dents
 * where it is pressed and lets one small wave go when the press lifts, and while it listens a
 * ring swells with the loudness of the voice. Under reduced motion it keeps still.
 *
 * Every box with dictation holds a place for the dot, but only one shows it: the box in use
 * (see boxInUse.ts). Leaving a box ends its dictation.
 */
export function DictationDot(props: DotProps): JSX.Element {
  const id = useId()
  const home = useRef<HTMLSpanElement>(null)
  const here = useBoxInUse(id)
  useEffect(() => {
    const el = home.current
    if (!el) return
    const box = el.closest('.composer-row, .dictate-wrap, .start-box') ?? el.parentElement
    const pick = (): void => pickBox(id)
    // The cursor arriving by keyboard, or a press of the mouse anywhere in the box.
    box?.addEventListener('focusin', pick)
    box?.addEventListener('pointerdown', pick)
    const leave = addBox(id, el)
    return () => {
      box?.removeEventListener('focusin', pick)
      box?.removeEventListener('pointerdown', pick)
      leave()
    }
  }, [id])
  return (
    <span className="dictate-home" ref={home}>
      {here && <Dot {...props} />}
    </span>
  )
}

function Dot({ text, onText, corner }: DotProps): JSX.Element {
  const { t } = useTranslation()
  const { state, problem, toggle, dot } = useDictation(text, onText)
  const on = state !== 'idle'
  const label = t(on ? 'lesson.dictation.stop' : 'lesson.dictation.start')
  // Each press lets one wave go; a new press takes the place of the last one's.
  const [wave, setWave] = useState(0)

  // A press that starts dictation sounds at once, before the microphone opens (the app goes quiet
  // from then on, so it never lands in the recording). A press that stops it sounds once the
  // microphone is let go and the app is no longer quiet.
  const stopped = useRef(false)
  useEffect(() => {
    if (state !== 'idle' || !stopped.current) return
    stopped.current = false
    playSound('soft')
  }, [state])
  const press = (el: HTMLElement): void => {
    if (el.closest('.tour-stage')) return
    if (on) stopped.current = true
    else playSound('press')
  }

  // The dot leans toward a pointer that comes near, and straightens when it goes.
  useEffect(() => {
    const el = dot.current
    if (!el || still()) return
    let frame = 0
    const move = (e: PointerEvent): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        const dx = e.clientX - (r.left + r.width / 2)
        const dy = e.clientY - (r.top + r.height / 2)
        const far = Math.hypot(dx, dy)
        // Nothing when far away; less again right over the dot, so it does not chase the pointer.
        const pull =
          far > NEAR || far < 0.5 ? 0 : (LEAN * (1 - far / NEAR) * Math.min(1, far / 8)) / far
        el.style.setProperty('--lean-x', `${(dx * pull).toFixed(2)}px`)
        el.style.setProperty('--lean-y', `${(dy * pull).toFixed(2)}px`)
      })
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => {
      window.removeEventListener('pointermove', move)
      cancelAnimationFrame(frame)
    }
  }, [dot])

  /** Where the press landed, for the dent and the wave: the middle for a press of the keyboard. */
  const contact = (el: HTMLElement, x: number | null, y: number | null): void => {
    const r = el.getBoundingClientRect()
    const drop = el.firstElementChild?.getBoundingClientRect() ?? r
    const at = { x: x ?? r.left + r.width / 2, y: y ?? r.top + r.height / 2 }
    el.style.setProperty('--press-x', `${(at.x - r.left).toFixed(1)}px`)
    el.style.setProperty('--press-y', `${(at.y - r.top).toFixed(1)}px`)
    el.style.setProperty('--dent-x', `${(at.x - drop.left).toFixed(1)}px`)
    el.style.setProperty('--dent-y', `${(at.y - drop.top).toFixed(1)}px`)
  }
  return (
    <span className="dictate" data-corner={corner || undefined} data-state={state}>
      <button
        ref={dot}
        type="button"
        className="dictate-dot"
        aria-pressed={on}
        aria-label={label}
        title={label}
        onPointerDown={(e) => contact(e.currentTarget, e.clientX, e.clientY)}
        onClick={(e) => {
          if (e.detail === 0) contact(e.currentTarget, null, null)
          setWave((w) => w + 1)
          press(e.currentTarget)
          toggle()
        }}
      >
        <span className="dictate-drop" aria-hidden="true" />
        {wave > 0 && <span className="dictate-wave" key={wave} aria-hidden="true" />}
      </button>
      {problem && (
        <span className="dictate-note" role="alert">
          {t(`lesson.dictation.problem.${problem}`)}
        </span>
      )}
    </span>
  )
}
