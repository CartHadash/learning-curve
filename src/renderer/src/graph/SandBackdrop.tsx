import { useEffect, useLayoutEffect, useRef, type JSX } from 'react'
import { SandField, type Anchor } from '../sand/field'
import { startSand, watchPixelRatio } from '../sand/runner'
import { onSchemeChange } from '../styles/scheme'
import type { View } from './viewport'

/** One grain per this many px² of window, and a ceiling for a big window. */
const AREA_PER_GRAIN = 900
const MAX_GRAINS = 1500
/** The grains' strength over the paper: faint enough never to compete with labels. */
const OPACITY = 0.09
/** The sand reaches this far (map px) past the outermost ideas. */
const MARGIN = 200
/** While only the drift moves, the sand is redrawn this often (living graph design 2026-12-04). */
const DRIFT_FPS = 10

export interface Extent {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * A faint layer of sand behind the graph (motion design 2026-12-03; living graph design
 * 2026-12-04). It lives in the map's own coordinates, so it pans and zooms with the dots, and its
 * grains stay the same size on screen. Each time the graph opens the grains lie evenly over the
 * ideas, then gather into rings round strong ideas and leave thin patches round fading ones; a
 * ripple runs out from a dot under the pointer, a drag leaves a short wake, and while the graph
 * is in front the sand drifts faintly. It sits above the paper and below the glows, and never
 * takes the pointer.
 */
export function SandBackdrop(props: {
  view: View
  /** The ideas' bounds, in map coordinates; null when there are none (no sand at all). */
  extent: Extent | null
  anchors: Anchor[]
  ripples: Array<{ x: number; y: number; id: number }>
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sand = useRef<{ field: SandField; wake(): void; stop(): void } | null>(null)
  const view = useRef(props.view)
  const anchors = useRef(props.anchors)
  const rippled = useRef(new Set<number>())
  const { extent } = props
  // Whole pixels are enough to tell a new extent from the old.
  const extentKey = extent
    ? [extent.x0, extent.y0, extent.x1, extent.y1].map(Math.round).join(',')
    : ''

  useLayoutEffect(() => {
    view.current = props.view
  })

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const host = canvas?.parentElement
    if (!canvas || !host) return
    const box = extentKey ? extentKey.split(',').map(Number) : null
    const colour = (): string =>
      getComputedStyle(canvas).getPropertyValue('--text').trim() || '#888'
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    // A new size or a new spread of ideas lays a new field: evenly, then it settles into shape.
    const lay = (): void => {
      sand.current?.stop()
      sand.current = null
      const r = host.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(r.width * dpr)
      canvas.height = Math.round(r.height * dpr)
      canvas.style.width = `${r.width}px`
      canvas.style.height = `${r.height}px`
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
      if (!box) return
      const [x0, y0, x1, y1] = box
      const w = x1 - x0 + 2 * MARGIN
      const h = y1 - y0 + 2 * MARGIN
      // As many grains as the window would hold, spread over the ideas.
      const grains = Math.min(MAX_GRAINS, (r.width * r.height) / AREA_PER_GRAIN)
      const field = new SandField({
        boxes: [{ x: x0 - MARGIN, y: y0 - MARGIN, w, h, fill: 1 }],
        density: grains / (w * h),
        seed: 11,
        maxGrains: MAX_GRAINS
      })
      field.setAnchors(anchors.current)
      if (!reduced) field.drift(true)
      sand.current = {
        field,
        ...startSand(canvas, field, {
          colour,
          pointerTarget: host,
          opacity: OPACITY,
          transform: () => view.current,
          fps: DRIFT_FPS
        })
      }
    }
    lay()
    let size = `${host.getBoundingClientRect().width}x${host.getBoundingClientRect().height}`
    const resized =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const r = host.getBoundingClientRect()
            const next = `${r.width}x${r.height}`
            if (next === size) return
            size = next
            lay()
          })
    resized?.observe(host)
    // The same size on a screen of another pixel ratio needs a canvas of another size.
    const stopWatching = watchPixelRatio(lay)
    // Light or dark changed: the grains' colour is read at each draw, so wake a sleeping field.
    const stopScheme = onSchemeChange(() => sand.current?.wake())
    // A drag leaves a short wake in the sand under the pointer.
    const onDrag = (e: PointerEvent): void => {
      if (!(e.buttons & 1) || !sand.current) return
      const r = host.getBoundingClientRect()
      const v = view.current
      sand.current.field.stir(
        (e.clientX - r.left - v.x) / v.k,
        (e.clientY - r.top - v.y) / v.k,
        e.movementX / v.k,
        e.movementY / v.k
      )
      sand.current.wake()
    }
    if (!reduced) host.addEventListener('pointermove', onDrag)
    return () => {
      host.removeEventListener('pointermove', onDrag)
      stopWatching()
      stopScheme()
      resized?.disconnect()
      sand.current?.stop()
      sand.current = null
    }
  }, [extentKey])

  // Strong and fading ideas changed: the sand reshapes round them.
  const anchorKey = props.anchors
    .map((a) => `${a.kind}:${Math.round(a.x)},${Math.round(a.y)}`)
    .join('|')
  useEffect(() => {
    anchors.current = props.anchors
    sand.current?.field.setAnchors(props.anchors)
    sand.current?.wake()
    // anchorKey stands for props.anchors.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorKey])

  // Each new ripple runs once.
  useEffect(() => {
    for (const r of props.ripples) {
      if (rippled.current.has(r.id)) continue
      rippled.current.add(r.id)
      sand.current?.field.ripple(r.x, r.y)
    }
    sand.current?.wake()
  }, [props.ripples])

  // The map moved: draw the sand where the map now is.
  useEffect(() => {
    sand.current?.wake()
  }, [props.view.x, props.view.y, props.view.k])

  return <canvas ref={canvasRef} className="graph-sand" aria-hidden="true" />
}
