// The graph of ideas, drawn on a canvas from the scene's scroll progress.
// 0 → 0.5: ideas appear one after another and link to what they build on, as the camera pulls back.
// 0.5 → 0.76: a few ideas fade. 0.76 → 1: they light up again, marked for review.

const SUBJECTS = {
  physics: [168, 152, 255],
  maths: [110, 160, 255],
  biology: [92, 206, 150],
  history: [235, 156, 92],
}

// x, y in a 1000 × 700 space; `on` lists the ideas each one builds on.
const IDEAS = [
  { id: 'light', label: 'Light', s: 'physics', x: 430, y: 330 },
  { id: 'wave', label: 'Wavelength', s: 'physics', x: 520, y: 250, on: ['light'], fades: true },
  { id: 'colour', label: 'Colour', s: 'physics', x: 590, y: 340, on: ['wave'] },
  { id: 'scatter', label: 'Scattering', s: 'physics', x: 500, y: 420, on: ['light', 'colour'] },
  { id: 'sky', label: 'Blue sky', s: 'physics', x: 610, y: 470, on: ['scatter'] },
  { id: 'sunset', label: 'Red sunsets', s: 'physics', x: 410, y: 500, on: ['scatter'] },
  { id: 'energy', label: 'Energy', s: 'physics', x: 330, y: 260, on: ['light'] },
  { id: 'slope', label: 'Slope', s: 'maths', x: 720, y: 170 },
  { id: 'limit', label: 'Limit', s: 'maths', x: 830, y: 120, fades: true },
  { id: 'deriv', label: 'Derivative', s: 'maths', x: 800, y: 230, on: ['slope', 'limit'] },
  { id: 'chain', label: 'Chain rule', s: 'maths', x: 900, y: 290, on: ['deriv'] },
  { id: 'integral', label: 'Integral', s: 'maths', x: 760, y: 330, on: ['deriv'] },
  { id: 'cell', label: 'Cell', s: 'biology', x: 250, y: 420 },
  { id: 'chloro', label: 'Chloroplast', s: 'biology', x: 200, y: 520, on: ['cell'] },
  { id: 'photo', label: 'Photosynthesis', s: 'biology', x: 320, y: 590, on: ['chloro', 'light', 'energy'] },
  { id: 'glucose', label: 'Glucose', s: 'biology', x: 470, y: 630, on: ['photo'], fades: true },
  { id: 'resp', label: 'Respiration', s: 'biology', x: 160, y: 640, on: ['glucose', 'cell'] },
  { id: 'press', label: 'Printing press', s: 'history', x: 140, y: 160 },
  { id: 'reform', label: 'Reformation', s: 'history', x: 250, y: 110, on: ['press'], fades: true },
  { id: 'renais', label: 'Renaissance', s: 'history', x: 90, y: 280, on: ['press'] },
  { id: 'newton', label: 'Newton’s optics', s: 'history', x: 300, y: 190, on: ['renais', 'light'] },
]
const byId = Object.fromEntries(IDEAS.map((n) => [n.id, n]))
IDEAS.forEach((n, i) => (n.order = i / IDEAS.length))

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const span = (p, a, b) => clamp((p - a) / (b - a))
const easeOut = (t) => 1 - Math.pow(1 - t, 3)
const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`

export function initGraph(canvas) {
  const ctx = canvas.getContext('2d')
  let w = 0
  let h = 0
  let dpr = 1
  const dust = Array.from({ length: 260 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: Math.random() * 1.1 + 0.2,
    a: Math.random() * 0.5 + 0.1,
    d: Math.random() * 0.6 + 0.2,
  }))

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2)
    w = canvas.clientWidth
    h = canvas.clientHeight
    canvas.width = w * dpr
    canvas.height = h * dpr
  }
  resize()
  addEventListener('resize', resize)

  return function draw(p) {
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize()
    const now = performance.now() / 1000
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    // Camera: starts close on "Light", pulls back to show the whole map.
    const pull = easeOut(span(p, 0, 0.5))
    const wide = w > 820
    // Wide screens keep the left third for the words, so the map fits in the rest.
    const fit = wide ? Math.min((w * 0.6) / 880, (h * 0.8) / 600) : Math.min(w / 900, (h * 0.6) / 600)
    const zoom = fit * (2.1 - 1.1 * pull)
    const focusX = 430 + (495 - 430) * pull
    const focusY = 330 + (375 - 330) * pull
    const cx = w * (wide ? 0.66 : 0.5)
    const cy = h * (wide ? 0.52 : 0.64)
    const X = (x) => cx + (x - focusX) * zoom
    const Y = (y) => cy + (y - focusY) * zoom

    // Star dust, drifting slower than the ideas for depth.
    for (const s of dust) {
      const x = (s.x * w + (1 - pull) * s.d * 60) % w
      const y = (s.y * h - p * s.d * 120 + h) % h
      ctx.fillStyle = `rgba(200,195,255,${s.a * (0.5 + 0.5 * Math.sin(now * s.d + s.x * 9))})`
      ctx.beginPath()
      ctx.arc(x, y, s.r, 0, Math.PI * 2)
      ctx.fill()
    }

    const appear = (n) => easeOut(span(p, 0.02 + n.order * 0.4, 0.08 + n.order * 0.4))
    const fade = span(p, 0.52, 0.66)
    const back = span(p, 0.8, 0.9)

    // A soft glow behind each subject's ideas.
    for (const [s, col] of Object.entries(SUBJECTS)) {
      const group = IDEAS.filter((n) => n.s === s)
      const shown = group.reduce((a, n) => a + appear(n), 0) / group.length
      if (shown <= 0) continue
      const gx = group.reduce((a, n) => a + X(n.x), 0) / group.length
      const gy = group.reduce((a, n) => a + Y(n.y), 0) / group.length
      const r = 200 * zoom
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, r)
      grad.addColorStop(0, rgba(col, 0.2 * shown))
      grad.addColorStop(1, rgba(col, 0))
      ctx.fillStyle = grad
      ctx.fillRect(gx - r, gy - r, r * 2, r * 2)
    }

    // Links, drawn out from the idea they build on.
    ctx.lineWidth = 1.2
    for (const n of IDEAS) {
      const t = appear(n)
      if (t <= 0 || !n.on) continue
      for (const id of n.on) {
        const m = byId[id]
        const x1 = X(m.x)
        const y1 = Y(m.y)
        const x2 = x1 + (X(n.x) - x1) * t
        const y2 = y1 + (Y(n.y) - y1) * t
        ctx.strokeStyle = `rgba(210,205,255,${0.22 * t})`
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      }
    }

    // The ideas themselves.
    ctx.textBaseline = 'middle'
    ctx.font = `500 ${Math.max(12, Math.min(15, 13 * zoom / fit / 1.4))}px "Golos Text", system-ui, sans-serif`
    for (const n of IDEAS) {
      const t = appear(n)
      if (t <= 0) continue
      const col = SUBJECTS[n.s]
      const x = X(n.x)
      const y = Y(n.y)
      const dim = n.fades ? fade * (1 - back) : 0
      const r = 7 * (0.6 + 0.4 * t)

      // halo
      const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 4)
      halo.addColorStop(0, rgba(col, 0.45 * t * (1 - dim * 0.9)))
      halo.addColorStop(1, rgba(col, 0))
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(x, y, r * 4, 0, Math.PI * 2)
      ctx.fill()

      if (dim > 0.05) {
        // Fading: a dotted ring around a dimmed dot.
        ctx.setLineDash([2, 4])
        ctx.strokeStyle = rgba(col, 0.8 * dim)
        ctx.beginPath()
        ctx.arc(x, y, r + 6, now * 0.6, now * 0.6 + Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
      }
      // the glossy dot, like the icon's ball
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r)
      g.addColorStop(0, `rgba(255,255,255,${0.95 * (1 - dim * 0.7)})`)
      g.addColorStop(0.35, rgba(col, 1 - dim * 0.7))
      g.addColorStop(1, rgba(col.map((c) => c * 0.55), 1 - dim * 0.7))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()

      // Back for review: a ring that pulses out.
      if (n.fades && back > 0) {
        const k = (now * 0.8) % 1
        ctx.strokeStyle = rgba(col, (1 - k) * 0.8 * back)
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(x, y, r + 4 + k * 18, 0, Math.PI * 2)
        ctx.stroke()
        ctx.lineWidth = 1.2
      }

      ctx.fillStyle = `rgba(235,232,255,${t * (1 - dim * 0.65)})`
      ctx.fillText(n.label, x + r + 8, y)

      if (n.fades && back > 0) {
        const tx = x + r + 8 + ctx.measureText(n.label).width + 10
        ctx.save()
        ctx.globalAlpha = back
        ctx.font = '500 11px "IBM Plex Mono", monospace'
        const label = 'review'
        const bw = ctx.measureText(label).width + 14
        ctx.fillStyle = rgba(col, 0.25)
        ctx.strokeStyle = rgba(col, 0.9)
        ctx.beginPath()
        ctx.roundRect(tx, y - 10, bw, 20, 10)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = 'rgba(245,243,255,1)'
        ctx.fillText(label, tx + 7, y + 0.5)
        ctx.restore()
      }
    }
  }
}
