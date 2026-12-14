/**
 * Draws a SandField on a canvas (motion design 2026-12-03), and only while it moves: a frame loop
 * runs while grains are settling or the pointer is over the canvas, then stops, so a still lesson
 * or graph costs nothing. It also stops while the window is hidden or the canvas is off screen,
 * sheds grains on a machine that can't keep up, and under Reduce Motion draws the sand once,
 * still. `canvas.dataset.awake` says whether the loop is running.
 */
import type { SandField } from './field'
import type { View } from '../graph/viewport'

/** A frame whose sand work takes longer than this (ms) counts as slow. */
const SLOW_MS = 12
/** After this many slow frames a quarter of the grains go. */
const SLOW_FRAMES = 10
/** Grain tones, as opacities of the one colour. */
const TONES = [0.95, 0.7, 0.45]
/** One frame of a 60 Hz screen (ms). */
const FRAME_MS = 1000 / 60
/** A ring's grains, all one tone, this many times the loose sand's opacity. */
const RING_BOOST = 3
/** A plain idea's looser ring is drawn a step lighter than a strong one's (2026-12-06). */
const SOFT_RING_BOOST = 2

/**
 * Calls `onChange` when the screen's pixel ratio changes (the window moved to another display, or
 * the zoom changed), which no resize event reports. A resolution query matches only the ratio it
 * was made for, so after each change it is made again for the new one. Returns a stop function.
 */
export function watchPixelRatio(onChange: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => undefined
  let query: MediaQueryList | null = null
  const changed = (): void => {
    arm()
    onChange()
  }
  function arm(): void {
    query?.removeEventListener?.('change', changed)
    query = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    query.addEventListener?.('change', changed)
  }
  arm()
  return () => {
    query?.removeEventListener?.('change', changed)
    query = null
  }
}

export function startSand(
  canvas: HTMLCanvasElement,
  field: SandField,
  opts: {
    colour: () => string
    pointerTarget?: HTMLElement
    /** How strong the grains are, 0–1 (the graph's backdrop is faint). */
    opacity?: number
    /** The field is in map coordinates, drawn through this view; grains keep their screen size. */
    transform?: () => View
    /** While only the drift moves, draw at most this many pictures a second (the graph: 20). */
    fps?: number
  }
): { wake(): void; stop(): void } {
  const ctx = canvas.getContext('2d')
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  let raf = 0
  let last = 0
  let slow = 0
  let stopped = false
  let onScreen = true
  let pointer: { x: number; y: number } | null = null
  let drawnAt = 0
  let drawnView = ''
  /** A timer standing in for frames while only the drift moves (between slow pictures). */
  let nap = 0
  /** Whether only the drift was moving at the last step: nothing changes it until the next. */
  let quiet = false
  const viewKey = (): string => {
    const v = opts.transform?.()
    return v ? `${v.x},${v.y},${v.k}` : ''
  }
  const setAwake = (on: boolean): void => {
    canvas.dataset.awake = on ? 'true' : 'false'
  }

  function draw(): void {
    if (!ctx) return
    // The canvas's own scale, so a frame drawn before a resize catches up is still in place.
    const dpr = canvas.clientWidth
      ? canvas.width / canvas.clientWidth
      : window.devicePixelRatio || 1
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const v = opts.transform?.() ?? { x: 0, y: 0, k: 1 }
    ctx.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * v.x, dpr * v.y)
    // A grain is the same size on screen at any zoom.
    const shrink = 1 / v.k
    ctx.fillStyle = opts.colour()
    const grains = field.grains()
    const opacity = opts.opacity ?? 1
    const pass = (alpha: number, take: (g: (typeof grains)[number]) => boolean): void => {
      ctx.globalAlpha = alpha
      ctx.beginPath()
      for (const g of grains) {
        if (!take(g)) continue
        const r = g.r * shrink
        ctx.moveTo(g.x + r, g.y)
        ctx.arc(g.x, g.y, r, 0, Math.PI * 2)
      }
      ctx.fill()
    }
    TONES.forEach((alpha, tone) => pass(alpha * opacity, (g) => !g.ring && g.tone === tone))
    // Sparse sand needs a darker ring to read as one (living graph design 2026-12-04, goal 9).
    pass(Math.min(1, SOFT_RING_BOOST * opacity), (g) => g.ring === 'settle')
    pass(Math.min(1, RING_BOOST * opacity), (g) => g.ring === 'gather')
    ctx.globalAlpha = 1
    drawnView = viewKey()
  }

  const focused = (): boolean => typeof document.hasFocus !== 'function' || document.hasFocus()

  const canRun = (): boolean => !stopped && onScreen && !document.hidden

  function frame(t: number): void {
    raf = 0
    if (!canRun()) {
      last = 0
      setAwake(false)
      return
    }
    // The window not in front: sleep (a focus event wakes it). A moved map is always drawn at
    // once, so the sand never lags a pan.
    if (!focused() && viewKey() === drawnView && drawnAt) {
      last = 0
      setAwake(false)
      return
    }
    // Only the drift moving: draw at the slow rate.
    if (quiet && viewKey() === drawnView) {
      const due = opts.fps ? drawnAt + 1000 / opts.fps - t : 0
      if (due > 1) {
        // Sleep until the next picture is due, rather than wake for every frame in between.
        nap = window.setTimeout(() => {
          nap = 0
          raf = requestAnimationFrame(frame)
        }, due)
        return
      }
    }
    drawnAt = t
    const dt = last ? (t - last) / 1000 : 1 / 60
    last = t
    const began = performance.now()
    field.step(dt, toMap(pointer))
    quiet = field.drifts && field.calm()
    draw()
    if (performance.now() - began > SLOW_MS && ++slow >= SLOW_FRAMES) {
      field.shed(0.25)
      slow = 0
    }
    if (field.resting()) {
      last = 0
      setAwake(false)
      return
    }
    // Only drifting: nap straight away until the next picture is due (one frame early, so the
    // frame that follows draws it).
    if (quiet && opts.fps && focused()) {
      nap = window.setTimeout(
        () => {
          nap = 0
          raf = requestAnimationFrame(frame)
        },
        Math.max(0, 1000 / opts.fps - FRAME_MS)
      )
      return
    }
    raf = requestAnimationFrame(frame)
  }

  /** Under Reduce Motion: the grains go straight to their places, drawn once. */
  function settleStill(): void {
    for (let i = 0; i < 600 && !field.resting(); i++) field.step(1 / 60, null)
    draw()
  }

  function wake(): void {
    if (stopped) return
    if (reduced) {
      settleStill()
      return
    }
    // Something changed (a ripple, a stir, the pointer, the map): no longer only drifting.
    quiet = false
    if (nap) {
      clearTimeout(nap)
      nap = 0
    }
    if (raf || !canRun()) return
    setAwake(true)
    raf = requestAnimationFrame(frame)
  }

  /** The pointer, in the field's own coordinates. */
  function toMap(p: { x: number; y: number } | null): { x: number; y: number } | null {
    const v = opts.transform?.()
    return p && v ? { x: (p.x - v.x) / v.k, y: (p.y - v.y) / v.k } : p
  }

  const target = opts.pointerTarget
  const onMove = (e: PointerEvent): void => {
    const r = canvas.getBoundingClientRect()
    pointer = { x: e.clientX - r.left, y: e.clientY - r.top }
    wake()
  }
  const onLeave = (): void => {
    pointer = null
    wake()
  }
  const onVisibility = (): void => wake()
  const onFocus = (): void => wake()
  // No pointerleave comes when the window loses focus, so the pointer is forgotten here.
  const onBlur = (): void => {
    pointer = null
    wake()
  }
  window.addEventListener('focus', onFocus)
  window.addEventListener('blur', onBlur)
  if (!reduced) {
    target?.addEventListener('pointermove', onMove)
    target?.addEventListener('pointerleave', onLeave)
  }
  document.addEventListener('visibilitychange', onVisibility)
  const seen =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((entries) => {
          onScreen = entries.some((e) => e.isIntersecting)
          wake()
        })
  seen?.observe(canvas)

  setAwake(false)
  if (reduced) settleStill()
  else {
    // The first picture, then the loop sleeps until something moves.
    draw()
    wake()
  }

  return {
    wake,
    stop(): void {
      stopped = true
      if (raf) cancelAnimationFrame(raf)
      clearTimeout(nap)
      raf = nap = 0
      setAwake(false)
      target?.removeEventListener('pointermove', onMove)
      target?.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      seen?.disconnect()
    }
  }
}
