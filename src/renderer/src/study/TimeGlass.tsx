import { useEffect, useRef, type JSX } from 'react'

/** The glass in CSS pixels: two fields of colour that meet at a point, with no outline. */
const W = 22
const H = 32
const MID = H / 2
/** How tall a field is, and how far its edge is from the side at the wide end. */
const FIELD = MID - 2
const SIDE = 2.5

const still = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** A field's outline: the upper one points down, the lower one up. */
function field(c: CanvasRenderingContext2D, upper: boolean): void {
  c.beginPath()
  if (upper) {
    c.moveTo(SIDE, 2)
    c.lineTo(W - SIDE, 2)
    c.lineTo(W / 2, MID - 0.5)
  } else {
    c.moveTo(W / 2, MID + 0.5)
    c.lineTo(W - SIDE, H - 2)
    c.lineTo(SIDE, H - 2)
  }
  c.closePath()
}

/**
 * The time left in this sitting, as colour (fix run B, 2026-12-13; it replaces the sand clock).
 * The upper field holds what is left, in the dot colour; the lower one fills with what has
 * passed. White particles drift in the upper field, and fall through the middle only while he
 * is studying. `left` is 1 at the start and 0 when the time is up. Nothing moves under reduced
 * motion or while the window is hidden.
 */
export function TimeGlass(props: { left: number; running: boolean }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const left = useRef(Math.min(1, Math.max(0, props.left)))
  useEffect(() => {
    left.current = Math.min(1, Math.max(0, props.left))
  }, [props.left])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || typeof canvas.getContext !== 'function') return
    const c = canvas.getContext('2d')
    if (!c) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = W * dpr
    canvas.height = H * dpr
    c.setTransform(dpr, 0, 0, dpr, 0, 0)

    // Fixed places, so the picture is the same each time it is drawn at rest.
    const drift = Array.from({ length: 7 }, (_, i) => ({
      x: ((i * 37) % 100) / 100,
      y: ((i * 61 + 13) % 100) / 100,
      phase: i * 1.7
    }))
    const fall = Array.from({ length: 8 }, (_, i) => ({
      y: i / 8,
      x: (((i * 53) % 100) / 100 - 0.5) * 2,
      speed: 0.55 + ((i * 29) % 45) / 100
    }))
    let top = ''
    let foot = ''
    let read = 0
    let frame = 0
    let last = 0

    const draw = (now: number): void => {
      // The colours follow the look and his dot colour; read again about once a second.
      if (now - read > 1000 || !top) {
        const css = getComputedStyle(canvas)
        top = css.color
        foot = css.caretColor
        read = now
      }
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0)
      last = now
      // The fields narrow toward the middle, so the level moves by the square root: equal
      // time, not equal height.
      const up = FIELD * Math.sqrt(left.current)
      const down = FIELD * (1 - Math.sqrt(left.current))
      c.clearRect(0, 0, W, H)
      for (const upper of [true, false]) {
        c.save()
        field(c, upper)
        c.globalAlpha = 0.3
        c.fillStyle = upper ? top : foot
        c.fill()
        c.clip()
        c.globalAlpha = 1
        c.fillStyle = upper ? top : foot
        if (upper) c.fillRect(0, MID - 0.5 - up, W, up + 1)
        else c.fillRect(0, H - 2 - down, W, down + 1)
        c.restore()
      }
      c.fillStyle = 'oklch(1 0 0)'
      for (const p of drift) {
        const y = MID - 2.5 - p.y * Math.max(0, up - 3.5)
        const half = ((MID - y) / FIELD) * (W / 2 - SIDE)
        c.globalAlpha = 0.4 + 0.4 * Math.sin(now / 700 + p.phase)
        if (up > 3) c.fillRect(W / 2 + (p.x - 0.5) * 2 * half * 0.7, y, 0.9, 0.9)
      }
      if (props.running && left.current > 0) {
        const floor = H - 3 - down
        for (const p of fall) {
          p.y += p.speed * dt * 0.9
          if (p.y > 1) p.y -= 1
          c.globalAlpha = 1 - p.y * 0.55
          c.fillRect(W / 2 + p.x * p.y * 3.4 - 0.5, MID + p.y * (floor - MID), 1, 1)
        }
      }
      c.globalAlpha = 1
    }

    const moving = props.running && !still()
    const loop = (now: number): void => {
      draw(now)
      frame = requestAnimationFrame(loop)
    }
    const start = (): void => {
      cancelAnimationFrame(frame)
      last = 0
      if (moving && !document.hidden) frame = requestAnimationFrame(loop)
      else draw(performance.now())
    }
    start()
    document.addEventListener('visibilitychange', start)
    // At rest the level still has to follow the minutes.
    const slow = moving ? 0 : window.setInterval(() => draw(performance.now()), 15000)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', start)
      if (slow) clearInterval(slow)
    }
  }, [props.running])

  return <canvas ref={ref} className="time-glass" width={W} height={H} aria-hidden="true" />
}
