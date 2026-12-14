import { useLayoutEffect, useRef, type JSX } from 'react'
import { SandField, type Box } from '../sand/field'
import { curveTop, currentFill } from '../sand/curve'
import { startSand, watchPixelRatio } from '../sand/runner'
import { onSchemeChange } from '../styles/scheme'
import { APPEARANCE_CHANGED } from '../home/useAppearance'

type StepState = 'done' | 'current' | 'todo'

/**
 * A slot's outline: the curve along its top, then straight down its sides. In percentages of
 * the slot, so it holds while the bar is resized between two measurements.
 */
function slot(seg: DOMRect, bar: DOMRect): string {
  const points: string[] = []
  for (let i = 0; i <= CUTS; i++) {
    const u = i / CUTS
    const top = curveTop((seg.left - bar.left + u * seg.width) / bar.width)
    points.push(`${(u * 100).toFixed(1)}% ${(top * 100).toFixed(1)}%`)
  }
  return `polygon(${points.join(', ')}, 100% 100%, 0% 100%)`
}

/** Grains per px² of settled sand at the normal sand amount, and a ceiling for wide bars. */
const DENSITY = 0.24
const MAX_GRAINS = 3200
const GRAIN_SIZE = 1.2
/** Grains keep this far (px) inside their segment, so none pokes over its edge. */
const INSET = 1
/** How near (px) the pointer comes before grains make way. */
const REACH = 16
/** The pebble that marks where he is keeps this far (px) inside the bar. */
const PEBBLE_INSET = 6

/** The curve over each step's slot is cut from this many straight pieces. */
const CUTS = 8

/**
 * The lesson's step bar, a learning curve cut into steps (final-version design §6.1; a curve
 * since the new look, batch 5; cut into steps on 2026-12-11, when he asked to see each step
 * apart). One slot per step, with a gap between them, its top following the curve. A step done
 * is full of sand, the one he is on is filled partway (further with each right answer in it,
 * `rights`), a step ahead is an empty slot, and a pebble sits on the curve where he is. When a
 * step fills, its grains fall in from above. The pointer brushes the grains aside. Shared by the
 * lesson and Review.
 */
export function StepSegments({
  states,
  rights = 0,
  lit = null
}: {
  states: StepState[]
  /** Right answers so far in the step he is on. */
  rights?: number
  /** The step the pointer or the keyboard is on, if any: its slot lights up. */
  lit?: number | null
}): JSX.Element | null {
  const barRef = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const hereRef = useRef<HTMLElement>(null)
  const sand = useRef<{ field: SandField; wake(): void; stop(): void } | null>(null)
  const key = `${states.join(',')}|${rights}`

  // The boxes, read from the segments as laid out, in the canvas's own (CSS) pixels: for each
  // step its sand under the curve. Each fill comes from the segment's data, not from the props:
  // the resize observer keeps the first render's copy of this function, and must still see the
  // steps as they are now. Also cuts each slot to the curve and moves the pebble.
  const boxes = (): Box[] => {
    const bar = barRef.current
    if (!bar) return []
    const origin = bar.getBoundingClientRect()
    const out: Box[] = []
    let end = 0
    for (const seg of bar.querySelectorAll<HTMLElement>('.seg')) {
      const r = seg.getBoundingClientRect()
      const x = r.left - origin.left + INSET
      const y = r.top - origin.top + INSET
      const w = Math.max(0, r.width - 2 * INSET)
      const h = Math.max(0, r.height - 2 * INSET)
      const state = seg.dataset.state as StepState
      const fill =
        state === 'done' ? 1 : state === 'current' ? currentFill(Number(seg.dataset.rights)) : 0
      // The curve runs across the whole bar; each segment has its own stretch of it.
      const across = (u: number): number =>
        origin.width > 0 ? curveTop((x + u * w) / origin.width) : 1
      out.push({ x, y, w, h, fill, top: across })
      if (origin.width > 0 && r.width > 0) seg.style.clipPath = slot(r, origin)
      if (fill > 0) end = x + w * fill
    }
    const here = hereRef.current
    if (here && origin.width > 0) {
      const px = Math.min(Math.max(end, PEBBLE_INSET), origin.width - PEBBLE_INSET)
      const py = Math.max(PEBBLE_INSET, curveTop(px / origin.width) * origin.height)
      here.style.translate = `${px.toFixed(1)}px ${py.toFixed(1)}px`
    }
    return out
  }

  // Sizes the canvas to the bar at the screen's pixel ratio.
  const size = (): void => {
    const bar = barRef.current
    const canvas = canvasRef.current
    if (!bar || !canvas) return
    const r = bar.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(r.width * dpr)
    canvas.height = Math.round(r.height * dpr)
    canvas.style.width = `${r.width}px`
    canvas.style.height = `${r.height}px`
  }

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const bar = barRef.current
    if (!canvas || !bar) return
    size()
    const css = (name: string): string => getComputedStyle(canvas).getPropertyValue(name).trim()
    // The learner's sand amount (less, normal, more) thins or thickens the curve too.
    const density = (): number => DENSITY * (Number(css('--sand-amount')) || 1)
    const field = new SandField({
      boxes: boxes(),
      density: density(),
      seed: 7,
      maxGrains: MAX_GRAINS,
      grainSize: GRAIN_SIZE,
      reach: REACH
    })
    const colour = (): string => css('--subject') || css('--accent') || '#888'
    // The pointer is followed on the box the bar sits in: in a lesson the steps' buttons lie over
    // the bar, in that box, and would otherwise keep every move to themselves.
    const pointerTarget = bar.parentElement ?? bar
    const run = startSand(canvas, field, { colour, pointerTarget })
    sand.current = { field, ...run }
    const refit = (): void => {
      size()
      field.setDensity(density())
      field.setBoxes(boxes())
      run.wake()
    }
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refit)
    resized?.observe(bar)
    const stopWatching = watchPixelRatio(refit)
    // Light or dark changed: draw the grains again in the new colour.
    const stopScheme = onSchemeChange(() => run.wake())
    // "Your look" changed: the colours, and perhaps the sand amount.
    window.addEventListener(APPEARANCE_CHANGED, refit)
    return () => {
      stopWatching()
      stopScheme()
      window.removeEventListener(APPEARANCE_CHANGED, refit)
      resized?.disconnect()
      run.stop()
      sand.current = null
    }
    // Made once per bar; later changes of the steps go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [states.length > 0])

  // A step done or begun, or a right answer: new grains fall into their places.
  useLayoutEffect(() => {
    const s = sand.current
    if (!s) return
    s.field.setBoxes(boxes())
    s.wake()
  }, [key])

  if (!states.length) return null
  return (
    <span className="segs" ref={barRef} aria-hidden="true">
      {states.map((s, i) => (
        <i
          key={i}
          className="seg"
          data-state={s}
          data-rights={s === 'current' ? rights : undefined}
          data-lit={i === lit || undefined}
        />
      ))}
      <canvas className="sand-curve" ref={canvasRef} />
      <i className="pebble seg-here" ref={hereRef} />
    </span>
  )
}
