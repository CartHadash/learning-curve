/*
 * Rich coloured pictures on a canvas (2026-12-15): `ui.canvas` and the pen it hands to the
 * builder's draw. The pen draws in the picture's own units, y going up, with blocks that would
 * otherwise take pages of canvas code: glowing lines and trails, dots, arrows, words that keep
 * inside the edge and off each other, axes, a colour key and two palettes that read on dark and
 * light. show-field.js, show-turn.js and show-3d.js add the bigger blocks. The page builder puts
 * these files into a page only when its script uses `ui.canvas`.
 *
 * The canvas is sized like the kit's own drawings: at most 560 by 400 in the lesson, as large as
 * the window allows over it, sharp on Retina, redrawn when it is resized or the theme changes, and
 * its words and lines grow with it.
 */
;(() => {
  'use strict'
  const LC = window.LC
  const S = (LC.canvas = {})
  /** The helpers a script may call outside a drawing. The other files add to it. */
  window.show = LC.show = {}
  const TAU = Math.PI * 2

  const finite = (v) => typeof v === 'number' && isFinite(v)
  const point = (v) => Array.isArray(v) && v.length >= 2 && finite(v[0]) && finite(v[1])
  S.finite = finite
  S.point = point
  S.fail = (what, problem) => {
    throw new Error(what + ': ' + problem)
  }

  // ---------- The stage ----------

  const SERIF = "'Iowan Old Style', 'Literata Variable', Georgia, serif"
  /** jsdom has no canvas: there a picture lays itself out and works things out, unpainted. */
  const drawable = typeof window.CanvasRenderingContext2D === 'function'
  const reduced = () => !!(LC.motion && LC.motion.reduced)
  const darkQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
  S.reduced = reduced

  /** A page colour, resolved to one a canvas can read (the variables hold calc() and var()). */
  let swatch = null
  const css = (name) => {
    if (!swatch) {
      swatch = document.createElement('i')
      swatch.style.display = 'none'
      document.body.append(swatch)
    }
    swatch.style.color = ''
    swatch.style.color = 'var(' + name + ')'
    return getComputedStyle(swatch).color
  }

  const stages = new Set()
  if (darkQuery && typeof darkQuery.addEventListener === 'function')
    darkQuery.addEventListener('change', () => stages.forEach((st) => st.redraw && st.redraw()))

  /** Room kept for the line and buttons under a watch, the dock under a hands-on picture, or the
   * edge round a still, over the whole window. */
  const RESERVE = { watch: 184, 'hands-on': 56 }
  const CARD = { width: 560, height: 400 }

  /** The canvas inside host, sized for the room: { el, ctx, w, h, dpr, k }. */
  S.stage = (host, aspect) => {
    let st = host.lcStage
    if (!st) {
      const el = LC.el('div', 'sp-stage')
      el.setAttribute('role', 'img')
      const canvas = el.appendChild(document.createElement('canvas'))
      host.replaceChildren(el)
      st = { el, canvas, ctx: drawable ? canvas.getContext('2d') : null, w: 0, h: 0, dpr: 0 }
      st.keep = {} // what a block keeps from one frame to the next, by name
      host.lcStage = el.lcStage = st
      stages.add(st)
      if (typeof ResizeObserver === 'function') {
        let pending = false
        new ResizeObserver(() => {
          if (pending) return
          pending = true
          window.requestAnimationFrame(() => {
            pending = false
            if (st.redraw) st.redraw()
          })
        }).observe(host)
      }
    }
    const full = document.documentElement.dataset.frame === 'full'
    const main = host.closest('main')
    const kind = (main && main.dataset.kind) || 'hands-on'
    const still = !!(main && main.dataset.still !== undefined)
    const room = Math.max(200, host.clientWidth || CARD.width)
    let w = full ? room : Math.min(room, CARD.width)
    let h = w / aspect
    const reserve = still ? RESERVE['hands-on'] : full && kind === 'hands-on' ? 240 : RESERVE[kind]
    const maxH = full ? Math.max(240, window.innerHeight - reserve) : CARD.height
    if (h > maxH) {
      h = maxH
      w = h * aspect
    }
    w = Math.floor(w)
    h = Math.floor(h)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    st.resized = st.w !== w || st.h !== h || st.dpr !== dpr
    if (st.resized) {
      st.w = w
      st.h = h
      st.dpr = dpr
      st.el.style.width = w + 'px'
      st.el.style.height = h + 'px'
      st.canvas.width = Math.round(w * dpr)
      st.canvas.height = Math.round(h * dpr)
    }
    // Words and lines: as drawn in the lesson's card, growing with the picture's area over a big
    // window, a little smaller on a narrow one.
    st.k = Math.max(0.85, Math.min(1.9, Math.sqrt((w * h) / (CARD.width * CARD.height))))
    st.kind = kind
    return st
  }

  /**
   * Seconds since the last frame, and whether the picture went back (Replay, or the check jumping
   * to a scene). Going round again in a loop is not going back, so what drifts carries on.
   */
  S.clock = (keep, now) => {
    const at = performance.now()
    const lap = LC.lap || 0
    const first = keep.step === undefined
    const lapped = !first && lap > keep.lap
    const back =
      first ||
      lap < keep.lap ||
      (!lapped && (now.step < keep.step || (now.step === keep.step && now.t < keep.t - 1e-6)))
    const dt = back ? 0 : Math.min(0.05, Math.max(0, (at - keep.at) / 1000))
    keep.step = now.step
    keep.t = now.t
    keep.at = at
    keep.lap = lap
    return { dt, restart: back }
  }

  // ---------- Colour ----------

  /** A colour round the wheel, f from 0 to 1 (0.08 gold, 0.35 green, 0.6 blue, 0.9 rose). */
  S.wheel = (f, dark, alpha, lift) => {
    const L = (dark ? 0.78 : 0.52) + (lift || 0)
    const C = dark ? 0.16 : 0.19
    const H = (((f % 1) + 1) % 1) * 360
    const a = alpha === undefined ? 1 : alpha
    return 'oklch(' + L.toFixed(3) + ' ' + C + ' ' + H.toFixed(1) + ' / ' + a + ')'
  }
  /** Low to high: faint and cool to hot and bright on dark; pale to deep on light. */
  const HEAT = {
    dark: [
      [38, 44, 120],
      [92, 52, 170],
      [196, 58, 140],
      [246, 118, 72],
      [255, 214, 120],
      [255, 250, 225]
    ],
    light: [
      [150, 175, 225],
      [80, 100, 205],
      [120, 50, 175],
      [190, 35, 105],
      [200, 60, 20],
      [120, 30, 10]
    ]
  }
  S.heatRgb = (v, dark) => {
    const stops = HEAT[dark ? 'dark' : 'light']
    const x = Math.max(0, Math.min(1, isFinite(v) ? v : 0)) * (stops.length - 1)
    const i = Math.min(stops.length - 2, Math.floor(x))
    const f = x - i
    return stops[i].map((c, j) => Math.round(c + (stops[i + 1][j] - c) * f))
  }
  S.heat = (v, dark, alpha) => {
    const [r, g, b] = S.heatRgb(v, dark)
    return 'rgba(' + r + ',' + g + ',' + b + ',' + (alpha === undefined ? 1 : alpha) + ')'
  }

  // ---------- Words ----------

  /** A word of the kit's own, in the lesson's language. */
  S.word = (name) => String((LC.words.show || {})[name] || name)

  // ---------- The pen ----------

  /** Everything a block can draw with. Each runs with `this` as the pen. */
  const B = (S.blocks = {})

  /** A colour from a style: a number is a place on the wheel, a name one of the page's inks. */
  const colour = (pen, c, fallback) => {
    if (c === undefined || c === null) return fallback || pen.ink.text
    if (typeof c === 'number') return S.wheel(c, pen.dark)
    return pen.ink[c] || c
  }
  S.colour = colour
  /** Applies a line style: colour, width (in the card's pixels), alpha, dash and glow. */
  const stroke = (pen, ctx, o, width) => {
    const c = colour(pen, o.color)
    ctx.strokeStyle = c
    ctx.fillStyle = c
    ctx.lineWidth = (o.width === undefined ? width : o.width) * pen.k
    ctx.globalAlpha = o.alpha === undefined ? 1 : o.alpha
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    if (o.dash) ctx.setLineDash([5 * pen.k, 5 * pen.k])
    glow(pen, ctx, o.glow, c)
    return c
  }
  /** A soft light round what is drawn next: strong on dark, faint on light, none if reduced. */
  const glow = (pen, ctx, amount, c) => {
    if (!amount) return
    ctx.shadowColor = c
    ctx.shadowBlur = (amount === true ? 12 : amount) * pen.k * (pen.dark ? 1 : 0.3)
  }
  S.glow = glow

  B.line = function (points, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx || !Array.isArray(points) || points.length < 2) return this
    ctx.save()
    const c = stroke(this, ctx, opt, 1.6)
    ctx.beginPath()
    points.forEach((q, i) => {
      const [x, y] = this.at(q)
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
    })
    if (opt.closed || opt.fill) ctx.closePath()
    if (opt.fill) {
      ctx.save()
      ctx.shadowBlur = 0
      ctx.fillStyle = opt.fill === true ? c : colour(this, opt.fill)
      ctx.globalAlpha *= opt.fill === true ? 0.18 : 1
      ctx.fill()
      ctx.restore()
    }
    if (opt.width !== 0) ctx.stroke()
    ctx.restore()
    return this
  }

  B.circle = function (centre, r, o) {
    const pts = Array.from({ length: 97 }, (_, i) => [
      centre[0] + r * Math.cos((i / 96) * TAU),
      centre[1] + r * Math.sin((i / 96) * TAU)
    ])
    return this.line(pts, { ...(o || {}), closed: true })
  }

  B.dot = function (p, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx || !point(p)) return this
    const [x, y] = this.at(p)
    const r = (opt.r === undefined ? 4 : opt.r) * this.k
    ctx.save()
    stroke(this, ctx, opt, 1.6)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, TAU)
    if (opt.ring) ctx.stroke()
    else ctx.fill()
    ctx.restore()
    return this
  }

  /** Many small dots in one go: a swarm's stills, samples, a cloud. */
  B.dots = function (points, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx) return this
    const r = (opt.r === undefined ? 1.6 : opt.r) * this.k
    ctx.save()
    stroke(this, ctx, opt, 1)
    for (const p of points) {
      if (!point(p)) continue
      const [x, y] = this.at(p)
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
    ctx.restore()
    return this
  }

  B.arrow = function (from, to, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx || !point(from) || !point(to)) return this
    const a = this.at(from)
    const b = this.at(to)
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
    const head = (opt.head === undefined ? 9 : opt.head) * this.k
    ctx.save()
    stroke(this, ctx, opt, 2)
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0] - Math.cos(ang) * head * 0.6, b[1] - Math.sin(ang) * head * 0.6)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(b[0], b[1])
    ctx.lineTo(b[0] - head * Math.cos(ang - 0.42), b[1] - head * Math.sin(ang - 0.42))
    ctx.lineTo(b[0] - head * Math.cos(ang + 0.42), b[1] - head * Math.sin(ang + 0.42))
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    return this
  }

  /** Where a point was: the newest end glows, the oldest fades (fade: false keeps it all). */
  B.trail = function (points, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx || !Array.isArray(points) || points.length < 2) return this
    const px = points.map((q) => this.at(q))
    const c = colour(this, opt.color, S.wheel(0.1, this.dark))
    const width = (opt.width === undefined ? 1.8 : opt.width) * this.k
    const fade = opt.fade !== false
    const n = px.length
    const CH = Math.max(2, Math.ceil(n / 60))
    ctx.save()
    ctx.strokeStyle = c
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (let i = 0; i < n - 1; i += CH) {
      const f = (i + CH / 2) / (n - 1) // 0 oldest, 1 newest
      const head = this.reduced ? 0 : Math.exp(-(1 - f) * n * 0.03)
      ctx.globalAlpha =
        (opt.alpha === undefined ? 1 : opt.alpha) * (fade ? 0.12 + 0.88 * f : 0.75 + 0.25 * head)
      ctx.lineWidth = width * (1 + 0.9 * head)
      if (opt.glow !== false && head > 0.05) glow(this, ctx, 16 * head, c)
      else ctx.shadowBlur = 0
      ctx.beginPath()
      ctx.moveTo(px[i][0], px[i][1])
      for (let j = i + 1; j <= Math.min(i + CH, n - 1); j++) ctx.lineTo(px[j][0], px[j][1])
      ctx.stroke()
    }
    ctx.restore()
    return this
  }

  /** A zero, a pole or a point of note: a ring, a cross, a dot, or + and - for a charge. */
  B.mark = function (p, kind, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx || !point(p)) return this
    const [x, y] = this.at(p)
    const r = (opt.r === undefined ? 6 : opt.r) * this.k
    ctx.save()
    stroke(this, ctx, { glow: 6, ...opt }, 2.2)
    if (opt.glow === undefined) ctx.shadowColor = 'rgba(0, 0, 0, 0.6)'
    ctx.beginPath()
    if (kind === 'cross') {
      ctx.moveTo(x - r, y - r)
      ctx.lineTo(x + r, y + r)
      ctx.moveTo(x + r, y - r)
      ctx.lineTo(x - r, y + r)
      ctx.stroke()
    } else if (kind === 'dot') {
      ctx.arc(x, y, r * 0.7, 0, TAU)
      ctx.fill()
    } else {
      ctx.arc(x, y, r, 0, TAU)
      ctx.stroke()
    }
    ctx.restore()
    return this
  }

  /**
   * Words at a point, kept inside the edge and off words already drawn this frame: a label is
   * moved below or above its place rather than laid over another.
   */
  B.text = function (words, p, o) {
    const opt = o || {}
    const ctx = this.ctx
    const text = String(words === undefined || words === null ? '' : words)
    if (!ctx || !text || !point(p)) return this
    const size = (opt.size || 13) * this.k
    ctx.save()
    ctx.font =
      (opt.italic ? 'italic ' : '') +
      (opt.weight || 500) +
      ' ' +
      size +
      'px ' +
      (opt.serif ? SERIF : this.font)
    const w = ctx.measureText(text).width
    const h = size * 1.25
    const align = opt.align || 'center'
    const [ax, ay] = this.at(p)
    let x = ax + (opt.dx || 0) * this.k
    let y = ay + (opt.dy || 0) * this.k
    const left = () => (align === 'left' ? x : align === 'right' ? x - w : x - w / 2)
    // A word on a panel keeps the panel inside the edge too.
    const pad = (opt.box ? 14 : 4) * this.k
    const keepIn = () => {
      x += Math.max(0, pad - left()) - Math.max(0, left() + w - (this.w - pad))
      y = Math.min(this.h - pad - h / 2, Math.max(pad + h / 2, y))
    }
    keepIn()
    const hits = () =>
      this.words.some(
        (b) =>
          left() < b[0] + b[2] && left() + w > b[0] && y - h / 2 < b[1] + b[3] && y + h / 2 > b[1]
      )
    if (opt.avoid !== false && hits()) {
      const start = y
      for (const move of [1, -1, 2, -2, 3, -3]) {
        y = start + move * h
        keepIn()
        if (!hits()) break
      }
    }
    this.words.push([left(), y - h / 2, w, h])
    if (opt.box) {
      ctx.save()
      panel(this, left() - 8 * this.k, y - h / 2 - 3 * this.k, w + 16 * this.k, h + 6 * this.k)
      ctx.restore()
    }
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.globalAlpha = opt.alpha === undefined ? 1 : opt.alpha
    ctx.lineJoin = 'round'
    if (opt.halo !== false && !opt.box) {
      ctx.lineWidth = 4 * this.k
      ctx.strokeStyle = typeof opt.halo === 'string' ? opt.halo : this.ink.panel
      ctx.strokeText(text, x, y)
    }
    ctx.fillStyle = colour(this, opt.color)
    ctx.fillText(text, x, y)
    ctx.restore()
    return this
  }

  /** A soft panel behind a key or a name, so it reads on any colour under it. */
  const panel = (pen, x, y, w, h) => {
    const ctx = pen.ctx
    ctx.save()
    ctx.shadowBlur = 0
    ctx.globalAlpha = 1
    ctx.fillStyle = pen.dark ? 'rgba(20, 18, 32, 0.76)' : 'rgba(250, 250, 255, 0.88)'
    ctx.beginPath()
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, 10 * pen.k)
    else ctx.rect(x, y, w, h)
    ctx.fill()
    ctx.restore()
  }
  S.panel = panel

  /** A friendly distance between ticks: about six across the wider side. */
  const tickStep = (span) => {
    const raw = span / 6
    const p = 10 ** Math.floor(Math.log10(raw))
    for (const m of [1, 2, 5, 10]) if (m * p >= raw * 0.75) return m * p
    return 10 * p
  }
  /** A number as it is printed: a real minus, and no long tails. */
  const num = (v) => {
    const r = Math.round(v * 1000) / 1000
    return (Object.is(r, -0) ? '0' : String(r)).replace('-', '−')
  }

  /** Axes through the origin with ticks; `i: true` names the upright one in steps of i. */
  B.axes = function (o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx) return this
    const [X, Y] = [this.x, this.y]
    const O = this.at([0, 0])
    const k = this.k
    const c = colour(this, opt.color, this.ink.muted)
    ctx.save()
    ctx.strokeStyle = c
    ctx.lineWidth = Math.max(1, k)
    ctx.globalAlpha = 0.85
    if (opt.color === 'white') ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)'
    ctx.beginPath()
    if (Y[0] < 0 && Y[1] > 0) {
      ctx.moveTo(0, O[1])
      ctx.lineTo(this.w, O[1])
    }
    if (X[0] < 0 && X[1] > 0) {
      ctx.moveTo(O[0], 0)
      ctx.lineTo(O[0], this.h)
    }
    ctx.stroke()
    ctx.restore()
    if (opt.ticks === false) return this
    const step = opt.step || tickStep(Math.max(X[1] - X[0], Y[1] - Y[0]))
    const on = opt.color === 'white' ? '#fff' : c
    const halo = opt.color === 'white' ? 'rgba(10, 10, 25, 0.55)' : undefined
    const yAt = Math.min(this.y[1], Math.max(this.y[0], 0))
    const xAt = Math.min(this.x[1], Math.max(this.x[0], 0))
    const tick = (q, across) => {
      const [x, y] = this.at(q)
      ctx.save()
      ctx.strokeStyle = opt.color === 'white' ? 'rgba(255, 255, 255, 0.8)' : c
      ctx.lineWidth = Math.max(1, k)
      ctx.beginPath()
      ctx.moveTo(x - (across ? 0 : 4 * k), y - (across ? 4 * k : 0))
      ctx.lineTo(x + (across ? 0 : 4 * k), y + (across ? 4 * k : 0))
      ctx.stroke()
      ctx.restore()
    }
    for (let v = Math.ceil(X[0] / step) * step; v < X[1] - step / 3; v += step) {
      if (Math.abs(v) < step / 1e6 || v < X[0] + step / 3) continue
      tick([v, yAt], true)
      this.text(num(v), [v, yAt], { dy: 12, size: 11, color: on, halo, avoid: false })
    }
    for (let v = Math.ceil(Y[0] / step) * step; v < Y[1] - step / 3; v += step) {
      if (Math.abs(v) < step / 1e6 || v < Y[0] + step / 3) continue
      const n = num(v)
      tick([xAt, v], false)
      const words = opt.i ? (n === '1' ? 'i' : n === '−1' ? '−i' : n + 'i') : n
      this.text(words, [xAt, v], {
        dx: -8,
        size: 11,
        align: 'right',
        color: on,
        halo,
        avoid: false
      })
    }
    return this
  }

  /**
   * A key in a corner: a strip from low to high (`heat`, the default), or the colour wheel
   * (`wheel: true`) for an angle; `marks` explains rings and crosses. Says what the colours mean,
   * since colour must never be the only sign.
   */
  B.key = function (o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!ctx) return this
    const k = this.k
    const measure = (t, more) => {
      ctx.save()
      ctx.font = (more && more.weight ? more.weight : 500) + ' ' + 11 * k + 'px ' + this.font
      const w = ctx.measureText(t).width
      ctx.restore()
      return w
    }
    const title = opt.title || S.word(opt.wheel ? 'angle' : 'strength')
    const marks = opt.marks || []
    const markW = marks.reduce((a, m) => a + measure(m.label) + 26 * k, 0)
    let w
    let h
    if (opt.wheel) {
      w = Math.max(104 * k, measure(title) + 20 * k, markW + 10 * k)
      h = 94 * k + (marks.length ? 18 * k : 0)
    } else {
      const lo = opt.from || S.word('weak')
      const hi = opt.to || S.word('strong')
      w =
        Math.max(measure(title, { weight: 600 }), measure(lo) + measure(hi) + 88 * k, markW) +
        20 * k
      h = 42 * k + (marks.length ? 18 * k : 0)
      opt.lo = lo
      opt.hi = hi
    }
    const where = opt.where || (opt.wheel ? 'top right' : 'bottom left')
    const x = /right/.test(where) ? this.w - w - 12 * k : 12 * k
    const y = /bottom/.test(where) ? this.h - h - 12 * k : 12 * k
    panel(this, x, y, w, h)
    this.words.push([x, y, w, h])
    const say = (t, tx, ty, more) => {
      ctx.save()
      ctx.font =
        ((more && more.weight) || 500) + ' ' + ((more && more.size) || 11) * k + 'px ' + this.font
      ctx.fillStyle = colour(this, more && more.color)
      ctx.textAlign = (more && more.align) || 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(t, tx, ty)
      ctx.restore()
    }
    let my
    if (opt.wheel) {
      const kr = 20 * k
      const cx = x + w / 2
      const cy = y + kr + 16 * k
      ctx.save()
      ctx.lineWidth = 7 * k
      for (let a = 0; a < 128; a++) {
        ctx.strokeStyle = opt.ring ? opt.ring(a / 128) : S.wheel(a / 128, this.dark)
        ctx.beginPath()
        ctx.arc(cx, cy, kr, -((a + 1.2) / 128) * TAU, -(a / 128) * TAU)
        ctx.stroke()
      }
      ctx.restore()
      const small = { size: 10 }
      say('0', cx + kr + 7 * k, cy, small)
      say('π', cx - kr - 7 * k, cy, { ...small, align: 'right' })
      say('π/2', cx, cy - kr - 9 * k, { ...small, align: 'center' })
      say('−π/2', cx, cy + kr + 10 * k, { ...small, align: 'center' })
      say(title, cx, cy + kr + 26 * k, { align: 'center', color: 'muted' })
      my = cy + kr + 44 * k
    } else {
      say(title, x + 10 * k, y + 13 * k, { weight: 600 })
      const by = y + 29 * k
      say(opt.lo, x + 10 * k, by, { color: 'muted' })
      const bx = x + 18 * k + measure(opt.lo)
      const bar = 64 * k
      const g = ctx.createLinearGradient(bx, 0, bx + bar, 0)
      for (let i = 0; i <= 5; i++) g.addColorStop(i / 5, S.heat(i / 5, this.dark))
      ctx.save()
      ctx.fillStyle = g
      ctx.fillRect(bx, by - 3 * k, bar, 6 * k)
      ctx.restore()
      say(opt.hi, bx + bar + 8 * k, by, { color: 'muted' })
      my = by + 18 * k
    }
    let mx = x + w / 2 - markW / 2 + 4 * k
    for (const m of marks) {
      ctx.save()
      ctx.strokeStyle = ctx.fillStyle = this.ink.text
      ctx.lineWidth = 1.6 * k
      const r = 4 * k
      const cx = mx + 4 * k
      ctx.beginPath()
      if (m.mark === 'cross') {
        ctx.moveTo(cx - r, my - r)
        ctx.lineTo(cx + r, my + r)
        ctx.moveTo(cx + r, my - r)
        ctx.lineTo(cx - r, my + r)
        ctx.stroke()
      } else if (m.mark === 'dot') {
        ctx.arc(cx, my, r * 0.8, 0, TAU)
        ctx.fill()
      } else {
        ctx.arc(cx, my, r, 0, TAU)
        ctx.stroke()
      }
      ctx.restore()
      say(m.label, mx + 13 * k, my)
      mx += measure(m.label) + 26 * k
    }
    return this
  }

  /** A place on the colour wheel (0 to 1), and a place on the strip from low to high. */
  B.hue = function (f, alpha, lift) {
    return S.wheel(f, this.dark, alpha, lift)
  }
  B.heat = function (v, alpha) {
    return S.heat(v, this.dark, alpha)
  }

  // ---------- The part ----------

  const range = (what, name, v, fallback) => {
    if (v === undefined) return fallback
    if (!point(v) || !(v[0] < v[1]))
      S.fail(what, name + ' is a range of two numbers, smallest first, such as [-4, 4]')
    return v
  }

  /** Redraws a hands-on picture that keeps moving (a swarm) on each frame while it is in view. */
  const keepMoving = (host, st) => {
    if (st.moving) return
    st.moving = true
    let seen = true
    if (typeof window.IntersectionObserver === 'function')
      new window.IntersectionObserver((e) => {
        seen = e[e.length - 1].isIntersecting
        if (seen) tick()
      }).observe(host)
    const tick = () => {
      if (st.frame) return
      st.frame = window.requestAnimationFrame(() => {
        st.frame = null
        if (!seen || !st.live || !host.isConnected || reduced()) return
        st.redraw()
        tick()
      })
    }
    tick()
  }

  const paint = (host, o) => {
    const what = 'ui.canvas'
    if (!o || typeof o.draw !== 'function') S.fail(what, 'needs draw: (pen) => { ... }')
    let X
    let Y
    if (o.fit !== undefined) {
      // Ranges that hold these points, with room round them (room: 0.14 of their size).
      if (!Array.isArray(o.fit) || !o.fit.length || !o.fit.every(point))
        S.fail(what, 'fit is a list of points [x, y] for the picture to hold')
      const xs = o.fit.map((q) => q[0])
      const ys = o.fit.map((q) => q[1])
      const lo = [Math.min(...xs), Math.min(...ys)]
      const hi = [Math.max(...xs), Math.max(...ys)]
      const pad =
        (o.room === undefined ? 0.14 : o.room) * Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-9)
      X = [lo[0] - pad, hi[0] + pad]
      Y = [lo[1] - pad, hi[1] + pad]
    } else {
      X = range(what, 'x', o.x, [-5, 5])
      Y = range(what, 'y', o.y, [-3, 3])
    }
    const st = S.stage(host, (X[1] - X[0]) / (Y[1] - Y[0]))
    st.redraw = () => paint(host, o)
    st.el.setAttribute('aria-label', typeof o.alt === 'string' && o.alt ? o.alt : LC.words.drawing)
    const now = LC.now || { step: 0, t: 1 }
    st.now = now // what is on screen, for the check
    const ctx = st.ctx
    const dark = !!(darkQuery && darkQuery.matches)
    const s = Math.min(st.w / (X[1] - X[0]), st.h / (Y[1] - Y[0]))
    const pen = {
      ctx,
      x: X,
      y: Y,
      w: st.w,
      h: st.h,
      k: st.k,
      dark,
      reduced: reduced(),
      step: now.step,
      t: now.t,
      scale: s,
      keep: st.keep,
      stage: st,
      words: [],
      font:
        getComputedStyle(document.documentElement).getPropertyValue('--font').trim() ||
        'system-ui, sans-serif',
      ink: {
        text: css('--text') || (dark ? '#ece9f4' : '#26213a'),
        muted: css('--muted') || (dark ? '#a6a1b8' : '#6a6480'),
        faint: css('--line-strong') || 'rgba(128, 128, 128, 0.4)',
        panel: css('--panel') || (dark ? '#1d1b26' : '#f7f6fb'),
        white: '#fff'
      },
      /** A point in the picture's units to the canvas's pixels. */
      at: (q) => [(q[0] - X[0]) * s, st.h - (q[1] - Y[0]) * s],
      /** The other way round, for a pixel to the picture's units. */
      from: (q) => [X[0] + q[0] / s, Y[0] + (st.h - q[1]) / s]
    }
    for (const name in B) pen[name] = B[name].bind(pen)
    st.live = false
    if (ctx) {
      ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0)
      ctx.clearRect(0, 0, st.w, st.h)
    }
    o.draw(pen)
    // A swarm in a hands-on picture drifts on by itself; in a watch the scenes move it.
    if (st.live && st.kind === 'hands-on' && !pen.reduced) keepMoving(host, st)
  }

  LC.parts.canvas = (host) => {
    host.classList.add('lc-own')
    return { update: (o) => paint(host, o) }
  }
})()
