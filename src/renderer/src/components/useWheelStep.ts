import { useEffect, useRef, type RefObject } from 'react'
import { createWheelGate } from '../../../core/home/wheel-gate'
import { playSound } from '../sound/useSound'

/** What one step of a wheel or an option sounds like: a knob click. */
export function stepFeedback(): void {
  playSound('knob')
}

/**
 * Scrolling over an element steps through choices: `step(-1)` for up, `step(1)` for down, once per
 * scroll gesture (the wheel gate absorbs a flick's momentum, yet lets a second deliberate scroll
 * step at once). The wheel is listened to by hand: React's own wheel handler is passive, and a
 * passive one cannot stop the page scrolling. While `enabled` the page never scrolls under the
 * pointer; when it is not, the element is left alone.
 */
export function useWheelStep(
  box: RefObject<HTMLElement | null>,
  step: (dir: -1 | 1) => void,
  enabled = true
): void {
  const gate = useRef(createWheelGate())
  const stepRef = useRef(step)
  useEffect(() => {
    stepRef.current = step
  })
  useEffect(() => {
    const el = box.current
    if (!el || !enabled) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const dir = gate.current.feed(e.deltaY, performance.now())
      if (dir) stepRef.current(dir)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [box, enabled])
}
