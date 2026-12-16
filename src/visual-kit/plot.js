/*
 * Plot: the plane and the scene, for maths and science pictures (visual run 2, 2026-12-15). Two
 * parts, `ui.plane` (axes, ticks and a grid) and `ui.scene` (the same drawing without them), take
 * a list of items in the picture's own units: curves, vectors, dots, areas, bars, a grid bent by a
 * map, springs and words. A page also reaches small maths helpers as `plot`.
 *
 * The look is ink, as in the app: the thing that matters in the strong ink (--accent), what
 * supports it in a lighter one (--muted), the plane itself faint (--line, --line-strong). Every
 * item is data, so a watch can mix two settings of it with motion.mix.
 */
;(() => {
  'use strict'
  const LC = window.LC
  /** The drawing's width in its own pixels; text is 14 of them, as in every visual. */
  const W = 360
  const TAU = Math.PI * 2

  // ---------- Words in maths ----------

  const SYMBOLS = {
    alpha: 'α',
    beta: 'β',
    gamma: 'γ',
    delta: 'δ',
    epsilon: 'ε',
    zeta: 'ζ',
    eta: 'η',
    theta: 'θ',
    iota: 'ι',
    kappa: 'κ',
    lambda: 'λ',
    mu: 'μ',
    nu: 'ν',
    xi: 'ξ',
    pi: 'π',
    rho: 'ρ',
    sigma: 'σ',
    tau: 'τ',
    phi: 'φ',
    chi: 'χ',
    psi: 'ψ',
    omega: 'ω',
    Gamma: 'Γ',
    Delta: 'Δ',
    Theta: 'Θ',
    Lambda: 'Λ',
    Pi: 'Π',
    Sigma: 'Σ',
    Phi: 'Φ',
    Psi: 'Ψ',
    Omega: 'Ω',
    cdot: '·',
    times: '×',
    div: '÷',
    pm: '±',
    to: '→',
    le: '≤',
    ge: '≥',
    ne: '≠',
    approx: '≈',
    infty: '∞',
    sqrt: '√',
    int: '∫',
    sum: '∑',
    partial: '∂',
    deg: '°',
    in: '∈',
    vec: '→'
  }
  const GREEK_SMALL = /^[α-ω]$/
  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  /**
   * SVG text markup for a short piece of maths: `x^2`, `a_{n+1}`, `\theta`, `2\pi r`. Single
   * letters lean as variables do, words such as sin stay upright, and a minus is a real minus.
   * Units after a number stay upright (`4 m`, `9.81 m/s^2`), and so does `\text{...}`. Nothing in
   * it can become a tag.
   */
  const UNIT =
    /^\s+((?:[A-Za-zµΩ°]+(?:\^-?\d+)?)(?:[/·](?:[A-Za-zµΩ°]+(?:\^-?\d+)?))*)(?![A-Za-z(])/
  const math = (text, upright) => {
    const s = text === undefined || text === null ? '' : String(text)
    let out = ''
    let i = 0
    const lean = (ch) => '<tspan font-style="italic">' + escape(ch) + '</tspan>'
    /** What a ^ or _ applies to: {a group}, a number, a \name or one character. */
    const operand = () => {
      if (s[i] === '{') {
        let depth = 0
        for (let j = i; j < s.length; j++) {
          if (s[j] === '{') depth++
          else if (s[j] === '}' && --depth === 0) {
            const body = s.slice(i + 1, j)
            i = j + 1
            return body
          }
        }
        const body = s.slice(i + 1)
        i = s.length
        return body
      }
      const run = /^(-?\d+(\.\d+)?|\\[A-Za-z]+|-?[^\s])/.exec(s.slice(i))
      i += run ? run[0].length : 1
      return run ? run[0] : ''
    }
    while (i < s.length) {
      const ch = s[i]
      if (ch === '\\') {
        const name = /^[A-Za-z]+/.exec(s.slice(i + 1))
        if (!name) {
          out += escape(s[i + 1] || '')
          i += 2
          continue
        }
        i += 1 + name[0].length
        if (name[0] === 'text' && s[i] === '{') {
          out += math(operand(), true)
          continue
        }
        const sym = Object.prototype.hasOwnProperty.call(SYMBOLS, name[0])
          ? SYMBOLS[name[0]]
          : name[0]
        out += GREEK_SMALL.test(sym) && !upright ? lean(sym) : escape(sym)
        continue
      }
      if ((ch === '^' || ch === '_') && i + 1 < s.length) {
        i += 1
        const body = operand()
        out +=
          '<tspan baseline-shift="' +
          (ch === '^' ? 'super' : 'sub') +
          '" font-size="72%">' +
          math(body, upright) +
          '</tspan>'
        continue
      }
      const number = /^\d+(\.\d+)?/.exec(s.slice(i))
      if (number) {
        out += number[0]
        i += number[0].length
        const unit = UNIT.exec(s.slice(i))
        if (unit) {
          out += unit[0].slice(0, unit[0].length - unit[1].length) + math(unit[1], true)
          i += unit[0].length
        }
        continue
      }
      const word = /^[A-Za-z]+/.exec(s.slice(i))
      if (word) {
        out += word[0].length === 1 && !upright ? lean(word[0]) : escape(word[0])
        i += word[0].length
        continue
      }
      if (ch === '-') {
        // A hyphen inside a word stays one; everywhere else it is a minus.
        const joins =
          /[A-Za-zА-Яа-яЁё]/.test(s[i - 1] || '') && /[A-Za-zА-Яа-яЁё]/.test(s[i + 1] || '')
        out += joins ? '-' : '−'
        i++
        continue
      }
      out += escape(ch)
      i++
    }
    return out
  }
  /** About how wide the words come out, in drawing pixels, for keeping them inside the edge. */
  const textWidth = (markup, size) => {
    const small = /<tspan baseline-shift[^>]*>([^<]*)/g
    let shrink = 0
    let m
    while ((m = small.exec(markup))) shrink += m[1].length * 0.28
    const plain = markup.replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '_')
    return (plain.length - shrink) * size * 0.56
  }
  const plainText = (markup) =>
    markup
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')

  // ---------- Maths helpers ----------

  const isPoint = (p) =>
    Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])

  /** The matrix [[a, b], [c, d]] applied to the point [x, y]. */
  const apply = (m, p) => [m[0][0] * p[0] + m[0][1] * p[1], m[1][0] * p[0] + m[1][1] * p[1]]
  const det = (m) => m[0][0] * m[1][1] - m[0][1] * m[1][0]
  /** The point turned by an angle in radians, anticlockwise, about `about` (the origin if left out). */
  const turn = (p, angle, about) => {
    const [cx, cy] = about || [0, 0]
    const [x, y] = [p[0] - cx, p[1] - cy]
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    return [cx + x * c - y * s, cy + x * s + y * c]
  }
  const polar = (r, angle) => [r * Math.cos(angle), r * Math.sin(angle)]
  /** Complex numbers as points: [a, b] is a + bi. */
  const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
  /** The slope of f at x. */
  const slope = (f, x) => {
    const h = 1e-5 * Math.max(1, Math.abs(x))
    return (f(x + h) - f(x - h)) / (2 * h)
  }
  /** Two points on the tangent to f at x, one unit apart across: draw it as a line `through`. */
  const tangent = (f, x) => {
    const y = f(x)
    return [
      [x, y],
      [x + 1, y + slope(f, x)]
    ]
  }
  /**
   * The rectangles that add up to the area under f from a to b: n of them, each as high as f at
   * its left edge, right edge or middle. `bars` goes straight into a bars item.
   */
  const riemann = (f, a, b, n, rule) => {
    const count = Math.max(1, Math.round(n))
    const how = rule === undefined ? 'mid' : rule
    const at = { left: 0, mid: 0.5, right: 1 }[how]
    if (at === undefined)
      throw new Error('A Riemann sum takes left, mid or right, not "' + how + '"')
    const w = (b - a) / count
    const bars = []
    let sum = 0
    for (let i = 0; i < count; i++) {
      const x0 = a + i * w
      const h = f(x0 + at * w)
      bars.push([x0, x0 + w, h])
      sum += h * w
    }
    return { bars, sum }
  }
  /** The area under f from a to b, by Simpson's rule: as exact as a picture needs. */
  const integral = (f, a, b, n) => {
    const count = 2 * Math.max(1, Math.round((n === undefined ? 512 : n) / 2))
    const w = (b - a) / count
    let sum = f(a) + f(b)
    for (let i = 1; i < count; i++) sum += (i % 2 ? 4 : 2) * f(a + i * w)
    return (sum * w) / 3
  }
  /**
   * The circles that draw a closed path when each turns at its own whole-number speed: the
   * path's Fourier series, largest circle first. Each term is { freq, r, phase }.
   */
  const fourier = (points, count) => {
    const N = points.length
    if (N < 2) return []
    const keep = Math.max(1, Math.round(count === undefined ? 24 : count))
    const half = Math.floor(N / 2)
    const terms = []
    for (let k = -half; k <= half; k++) {
      // An even count has one middle frequency; keeping it at +half makes the samples exact.
      if (N % 2 === 0 && k === -half) continue
      let re = 0
      let im = 0
      for (let j = 0; j < N; j++) {
        const a = (-TAU * k * j) / N
        const [x, y] = points[j]
        re += x * Math.cos(a) - y * Math.sin(a)
        im += x * Math.sin(a) + y * Math.cos(a)
      }
      terms.push({ freq: k, r: Math.hypot(re, im) / N, phase: Math.atan2(im, re) })
    }
    return terms.sort((a, b) => b.r - a.r || Math.abs(a.freq) - Math.abs(b.freq)).slice(0, keep)
  }
  /**
   * Where the chain of circles stands at t (0 to 1 is one whole turn of the slowest): the centre
   * of each circle in turn, then the tip that draws.
   */
  const epicycles = (terms, t) => {
    const chain = [[0, 0]]
    let [x, y] = [0, 0]
    for (const { freq, r, phase } of terms) {
      const a = TAU * freq * t + phase
      x += r * Math.cos(a)
      y += r * Math.sin(a)
      chain.push([x, y])
    }
    return chain
  }
  /** The point a fraction f of the way along a line of points. */
  const along = (points, f, closed) => {
    const line = LC.motion.trace(points, f, closed)
    return line[line.length - 1].slice()
  }
  /** n corners of a regular shape around a centre, the first straight up unless `start` turns it. */
  const regular = (n, r, centre, start) => {
    const [cx, cy] = centre || [0, 0]
    const first = start === undefined ? Math.PI / 2 : start
    const count = Math.max(3, Math.round(n))
    return Array.from({ length: count }, (_, i) => {
      const a = first + (TAU * i) / count
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
    })
  }
  /** A circle as points, for morphing it into another shape. */
  const ring = (centre, r, n) => {
    const count = Math.max(8, Math.round(n === undefined ? 96 : n))
    const [cx, cy] = centre || [0, 0]
    return Array.from({ length: count }, (_, i) => [
      cx + r * Math.cos((TAU * i) / count),
      cy + r * Math.sin((TAU * i) / count)
    ])
  }
  /**
   * A number source that gives the same numbers for the same seed, for scattering particles:
   * call it for the next number from 0 up to 1.
   */
  const seeded = (seed) => {
    let s = Math.abs(Math.round(seed === undefined ? 1 : seed)) % 2147483646
    if (s === 0) s = 1
    return () => (s = (s * 16807) % 2147483647) / 2147483647
  }
  /**
   * Where something starting at x0 with speed v is after time t, bouncing between lo and hi:
   * one coordinate of a particle in a box.
   */
  const bounce = (x0, v, lo, hi, t) => {
    const size = hi - lo
    if (!(size > 0)) return lo
    let d = (x0 - lo + v * t) % (2 * size)
    if (d < 0) d += 2 * size
    return lo + (d <= size ? d : 2 * size - d)
  }

  // ---------- The drawing ----------

  const LOOKS = {
    main: { ink: 'var(--accent)', soft: 'var(--accent-soft)', width: 2.5 },
    second: { ink: 'var(--muted)', soft: 'var(--accent-soft)', width: 2 },
    faint: { ink: 'var(--line-strong)', soft: 'var(--accent-soft)', width: 1.25 },
    good: { ink: 'var(--success)', soft: 'var(--success-soft)', width: 2.5 },
    bad: { ink: 'var(--danger)', soft: 'var(--danger-soft)', width: 2.5 },
    text: { ink: 'var(--text)', soft: 'var(--accent-soft)', width: 2 }
  }
  const lookOf = (item) => {
    const name = item.look === undefined ? 'main' : item.look
    if (!Object.prototype.hasOwnProperty.call(LOOKS, name))
      throw new Error(
        'There is no look called "' + name + '": use ' + Object.keys(LOOKS).join(', ')
      )
    return LOOKS[name]
  }
  /** What an item is, by its first key that names a kind. */
  const KINDS = [
    'warp',
    'area',
    'bars',
    'fn',
    'curve',
    'line',
    'circle',
    'angle',
    'spring',
    'vector',
    'dots',
    'dot',
    'text'
  ]
  const kindOf = (item) => {
    if (!item || typeof item !== 'object')
      throw new Error('Each item in a plane or scene is an object, such as { fn: (x) => x * x }')
    const kind = KINDS.find((k) => k in item)
    if (!kind) throw new Error('An item needs one of: ' + KINDS.join(', '))
    return kind
  }

  const num = (v) => String(Math.round(v * 100) / 100)
  /** A tidy step for about `want` marks across a range: 1, 2 or 5 times a power of ten. */
  const niceStep = (range, want) => {
    const raw = range / want
    const p = Math.pow(10, Math.floor(Math.log10(raw)))
    return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw * 0.999)
  }
  const tickWord = (v, step) => {
    const places = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
    // 1 rather than 1.0, while 0.5 keeps its point.
    const text = Math.abs(v) < step / 1e6 ? '0' : String(Number(v.toFixed(places)))
    return text.replace('-', '−')
  }
  /** k halves of π as words: π/2, π, 3π/2. */
  const piWord = (k) => {
    if (k === 0) return '0'
    const sign = k < 0 ? '−' : ''
    const n = Math.abs(k)
    if (n % 2 === 0) return sign + (n === 2 ? '' : n / 2) + 'π'
    return sign + (n === 1 ? '' : n) + 'π/2'
  }
  const range = (r, fallback, name) => {
    if (r === undefined) return fallback
    if (!Array.isArray(r) || r.length !== 2 || !(r[1] > r[0]))
      throw new Error(name + ' is a range [from, to] with from below to')
    return r
  }

  /** The tallest a drawing grows, in its own pixels, before it gets narrower instead. */
  const TALLEST = 400
  /** The narrowest it gets, so words still fit across it. */
  const NARROWEST = 200
  /** Items whose shape is only true with one unit the same length both ways. */
  const SHAPED = ['circle', 'angle', 'vector', 'warp']
  const shaped = (items) =>
    Array.isArray(items) &&
    items.some((item) => item && typeof item === 'object' && SHAPED.some((k) => k in item))

  /**
   * Where the picture's units land in the drawing, and how big it is. A scene always keeps one
   * unit the same length both ways, and so does a plane with circles, angles, arrows or a bent
   * grid, or whose ranges give a sensible height: a drawing that would be too tall gets narrower
   * rather than squashed. Only a plain graph may stretch `y`. `fit` is how a stretchable plane
   * is matched to the picture beside it: the same top and unit height, or the same height.
   */
  const frameFor = (o, axes, fit) => {
    const xr = range(o.x, axes ? [-5, 5] : [0, 10], 'x')
    const yr = range(o.y, axes ? [-3, 3] : [0, 6], 'y')
    const pad = axes ? { l: 34, r: 16, t: 16, b: 28 } : { l: 12, r: 12, t: 12, b: 12 }
    const xs = xr[1] - xr[0]
    const ys = yr[1] - yr[0]
    let width = W
    let pw = W - pad.l - pad.r
    let ux = pw / xs
    const natural = ux * ys
    const given = typeof o.height === 'number' && o.height > 80 ? o.height - pad.t - pad.b : null
    const equal =
      o.equal === true ||
      (o.equal !== false &&
        (!axes || shaped(o.items) || (given === null && natural >= 120 && natural <= TALLEST)))
    let ph
    let uy
    if (equal) {
      // The room it may take, then one unit that fits both ways in it.
      const room = given === null ? TALLEST : given
      ux = Math.min(ux, room / ys)
      uy = ux
      ph = ux * ys
      pw = ux * xs
      width = pad.l + pw + pad.r
      if (width < NARROWEST) {
        pad.l += (NARROWEST - width) / 2
        pad.r += (NARROWEST - width) / 2
        width = NARROWEST
      }
    } else {
      ph = given === null ? (natural < 120 || natural > 330 ? 220 : natural) : given
      uy = ph / ys
    }
    if (fit && axes && o.equal !== true && given === null && !shaped(o.items)) {
      if (fit.top !== undefined) pad.t = fit.top
      // With the x axis inside the picture, its numbers need no room underneath: the same
      // bottom as the picture beside it makes the two the same size, so they scale alike.
      if (fit.bottom !== undefined && yr[0] < 0 && yr[1] > 0) pad.b = fit.bottom
      ph = fit.ph !== undefined ? fit.ph : fit.H - pad.t - pad.b
      ph = Math.max(120, Math.min(TALLEST, ph))
      ux = pw / xs
      uy = ph / ys
    }
    const H = Math.round(pad.t + ph + pad.b)
    const W2 = Math.round(width * 100) / 100
    const at = (p) => [pad.l + (p[0] - xr[0]) * ux, pad.t + (yr[1] - p[1]) * uy]
    const back = (q) => [xr[0] + (q[0] - pad.l) / ux, yr[1] - (q[1] - pad.t) / uy]
    // A plain graph with no height of its own may still be matched to a picture beside it.
    const free = axes && o.equal !== true && given === null && !shaped(o.items)
    return { xr, yr, pad, pw, ph, ux, uy, W: W2, H, at, back, free }
  }

  const pts = (f, list) => list.map((p) => f.at(p))
  const stroke = (look, item, width) =>
    'fill="none" stroke="' +
    look.ink +
    '" stroke-width="' +
    (width === undefined ? look.width : width) +
    '" stroke-linecap="round" stroke-linejoin="round"' +
    (item.dash ? ' stroke-dasharray="6 6"' : '') +
    (item.opacity !== undefined
      ? ' opacity="' + num(Math.max(0, Math.min(1, item.opacity))) + '"'
      : '')
  const faded = (item) =>
    item.opacity !== undefined
      ? ' opacity="' + num(Math.max(0, Math.min(1, item.opacity))) + '"'
      : ''

  /** Pieces of y = f(x) across the plane, broken where f has no value or leaps off the picture. */
  const fnPieces = (f, item, fr) => {
    const a = Math.max(fr.xr[0], item.from === undefined ? -Infinity : item.from)
    const b = Math.min(fr.xr[1], item.to === undefined ? Infinity : item.to)
    if (!(b > a)) return []
    const n = 240
    const pieces = []
    let piece = []
    const tall = fr.yr[1] - fr.yr[0]
    let last = null
    for (let i = 0; i <= n; i++) {
      const x = a + ((b - a) * i) / n
      const y = item.fn(x)
      const ok = Number.isFinite(y)
      if (!ok || (last !== null && Math.abs(y - last) > tall * 2)) {
        if (piece.length > 1) pieces.push(piece)
        piece = []
      }
      if (ok) piece.push([x, Math.max(fr.yr[0] - tall, Math.min(fr.yr[1] + tall, y))])
      last = ok ? y : null
    }
    if (piece.length > 1) pieces.push(piece)
    return pieces
  }

  const arrowHead = (from, to, look, item) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1])
    const head = Math.min(11, len * 0.45)
    const [ux, uy] = [(to[0] - from[0]) / len, (to[1] - from[1]) / len]
    const base = [to[0] - ux * head, to[1] - uy * head]
    const side = head * 0.42
    const corner = (s) => [base[0] - uy * side * s, base[1] + ux * side * s]
    return {
      shaft: base,
      head:
        '<path d="' +
        LC.motion.path([to, corner(1), corner(-1)], true) +
        '" fill="' +
        look.ink +
        '" stroke="' +
        look.ink +
        '" stroke-width="1" stroke-linejoin="round"' +
        faded(item) +
        '/>'
    }
  }

  /** The faint grid of the plane at the tick steps. */
  const gridLines = (fr, step, ghost) => {
    let d = ''
    const [sx, sy] = step
    for (let x = Math.ceil(fr.xr[0] / sx - 1e-9) * sx; x <= fr.xr[1] + 1e-9; x += sx) {
      const [px] = fr.at([x, 0])
      d += 'M' + num(px) + ' ' + num(fr.pad.t) + ' V' + num(fr.pad.t + fr.ph) + ' '
    }
    for (let y = Math.ceil(fr.yr[0] / sy - 1e-9) * sy; y <= fr.yr[1] + 1e-9; y += sy) {
      const [, py] = fr.at([0, y])
      d += 'M' + num(fr.pad.l) + ' ' + num(py) + ' H' + num(fr.pad.l + fr.pw) + ' '
    }
    // Under a bent grid the plane's own grid is a dotted ghost of how it was.
    return (
      '<path d="' +
      d +
      '" fill="none" stroke="' +
      (ghost ? 'var(--line-strong)' : 'var(--line)') +
      '" stroke-width="1"' +
      (ghost ? ' stroke-dasharray="1 4" stroke-linecap="round"' : '') +
      '/>'
    )
  }

  /** The lines of the plane's grid after a map: a matrix, or a function from point to point. */
  const warpLines = (item, fr, step) => {
    const map = typeof item.warp === 'function' ? item.warp : (p) => apply(item.warp, p)
    const s = item.step === undefined ? Math.max(step[0], step[1]) : item.step
    if (!(s > 0)) throw new Error('A warp step is a number above 0')
    // Enough of the plane that its picture covers the view, as far as a matrix can say.
    let [x0, x1, y0, y1] = [fr.xr[0], fr.xr[1], fr.yr[0], fr.yr[1]]
    if (typeof item.warp !== 'function') {
      const d = det(item.warp)
      if (Math.abs(d) > 1e-6) {
        const inv = [
          [item.warp[1][1] / d, -item.warp[0][1] / d],
          [-item.warp[1][0] / d, item.warp[0][0] / d]
        ]
        const corners = [
          [x0, y0],
          [x0, y1],
          [x1, y0],
          [x1, y1]
        ].map((p) => apply(inv, p))
        x0 = Math.min(...corners.map((p) => p[0]))
        x1 = Math.max(...corners.map((p) => p[0]))
        y0 = Math.min(...corners.map((p) => p[1]))
        y1 = Math.max(...corners.map((p) => p[1]))
      }
    }
    const wide = Math.max(x1 - x0, y1 - y0)
    const cap = 40 * s
    if (wide > cap) {
      const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2]
      ;[x0, x1, y0, y1] = [cx - cap / 2, cx + cap / 2, cy - cap / 2, cy + cap / 2]
    }
    const k0 = (v) => Math.floor(v / s) * s
    const look = lookOf(item.look === undefined ? { look: 'second' } : item)
    const curved = typeof item.warp === 'function'
    const n = curved ? 48 : 1
    let lines = ''
    let axesD = ''
    const line = (a, b) => {
      const list = []
      for (let i = 0; i <= n; i++) list.push(fr.at(map(LC.motion.mix(a, b, i / n))))
      return curved ? LC.motion.smooth(list) : LC.motion.path(list)
    }
    for (let x = k0(x0); x <= x1 + s / 2; x += s) {
      const d = line([x, y0 - s], [x, y1 + s])
      if (Math.abs(x) < s / 1e6) axesD += d
      else lines += d
    }
    for (let y = k0(y0); y <= y1 + s / 2; y += s) {
      const d = line([x0 - s, y], [x1 + s, y])
      if (Math.abs(y) < s / 1e6) axesD += d
      else lines += d
    }
    return (
      '<path d="' +
      lines +
      '" fill="none" stroke="' +
      look.ink +
      '" stroke-width="1.1" opacity="0.8"' +
      faded(item) +
      '/><path d="' +
      axesD +
      '" fill="none" stroke="' +
      look.ink +
      '" stroke-width="1.75"' +
      faded(item) +
      '/>'
    )
  }

  const spring = (a, b, item, fr) => {
    const coils = Math.max(2, Math.round(item.coils === undefined ? 8 : item.coils))
    const [pa, pb] = [fr.at(a), fr.at(b)]
    const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1
    const [ux, uy] = [(pb[0] - pa[0]) / len, (pb[1] - pa[1]) / len]
    const width = (item.width === undefined ? 0.25 : item.width) * fr.ux
    const end = Math.min(10, len * 0.15)
    const list = [pa, [pa[0] + ux * end, pa[1] + uy * end]]
    const zig = coils * 2
    for (let i = 1; i < zig; i++) {
      const f = end + ((len - 2 * end) * i) / zig
      const side = (i % 2 ? 1 : -1) * width
      list.push([pa[0] + ux * f - uy * side, pa[1] + uy * f + ux * side])
    }
    list.push([pb[0] - ux * end, pb[1] - uy * end], pb)
    return list
  }

  /**
   * The whole drawing for one setting, as SVG text inside the svg, and its frame. `id` keeps its
   * clip apart from another plane's.
   */
  const build = (o, axes, id, fit) => {
    const fr = frameFor(o, axes, fit)
    const items = o.items || []
    if (!Array.isArray(items)) throw new Error('items is a list')
    const xStep = o.pi
      ? (Math.PI / 2) * Math.max(1, Math.round((fr.xr[1] - fr.xr[0]) / (Math.PI / 2) / 9))
      : o.step
        ? o.step[0]
        : niceStep(fr.xr[1] - fr.xr[0], 8)
    const yStep = o.step ? o.step[1] : niceStep(fr.yr[1] - fr.yr[0], fr.ph > 180 ? 7 : 5)
    const step = [xStep, yStep]
    const showGrid = o.grid === undefined ? axes : o.grid
    let back = ''
    let body = ''
    let marks = ''
    const words = []
    const word = (markup, p, o2) =>
      words.push({
        markup,
        p,
        anchor: o2.anchor,
        look: o2.look,
        size: o2.size,
        dx: o2.dx,
        dy: o2.dy,
        opacity: o2.opacity
      })

    const warped = items.some((item) => item && typeof item === 'object' && 'warp' in item)
    if (showGrid) back += gridLines(fr, step, warped)

    // The axes, through the origin when it is in view, otherwise along the edge.
    if (axes) {
      const ox = fr.xr[0] <= 0 && fr.xr[1] >= 0 ? 0 : fr.xr[0]
      const oy = fr.yr[0] <= 0 && fr.yr[1] >= 0 ? 0 : fr.yr[0]
      const [ax, ay] = fr.at([ox, oy])
      const left = fr.pad.l
      const right = fr.pad.l + fr.pw
      const top = fr.pad.t
      const bottom = fr.pad.t + fr.ph
      marks +=
        '<path d="M' +
        num(left) +
        ' ' +
        num(ay) +
        ' H' +
        num(right) +
        ' M' +
        num(ax) +
        ' ' +
        num(top) +
        ' V' +
        num(bottom) +
        '" fill="none" stroke="var(--line-strong)" stroke-width="1.25"' +
        (warped ? ' stroke-dasharray="1 4" stroke-linecap="round"' : '') +
        '/>'
      if (o.ticks !== false) {
        let ticks = ''
        const origin = ox === 0 && oy === 0
        for (let i = Math.ceil(fr.xr[0] / xStep - 1e-9); i * xStep <= fr.xr[1] + 1e-9; i++) {
          const x = i * xStep
          if (origin && i === 0) continue
          const [px] = fr.at([x, 0])
          ticks += 'M' + num(px) + ' ' + num(ay - 3) + ' V' + num(ay + 3) + ' '
          const k = o.pi ? Math.round(x / (Math.PI / 2)) : 0
          words.push({
            markup: escape(o.pi ? piWord(k) : tickWord(x, xStep)),
            p: [px, ay + 16],
            anchor: 'middle',
            tick: true
          })
        }
        for (let i = Math.ceil(fr.yr[0] / yStep - 1e-9); i * yStep <= fr.yr[1] + 1e-9; i++) {
          const y = i * yStep
          if (origin && i === 0) continue
          const [, py] = fr.at([0, y])
          ticks += 'M' + num(ax - 3) + ' ' + num(py) + ' H' + num(ax + 3) + ' '
          words.push({
            markup: escape(tickWord(y, yStep)),
            p: [ax - 7, py + 4],
            anchor: 'end',
            tick: true
          })
        }
        if (origin) words.push({ markup: '0', p: [ax - 6, ay + 15], anchor: 'end', tick: true })
        marks +=
          '<path d="' + ticks + '" fill="none" stroke="var(--line-strong)" stroke-width="1.25"/>'
      }
      const names = o.labels || []
      if (names[0]) word(math(names[0]), [right, ay - 8], { anchor: 'end', look: 'second' })
      if (names[1]) word(math(names[1]), [ax + 8, top + 10], { anchor: 'start', look: 'second' })
    }

    const named = []
    /** Dots, and the rings of those that can be dragged: words keep off them. */
    const blocks = []
    for (const item of items) {
      const kind = kindOf(item)
      const look =
        kind === 'text'
          ? lookOf({ look: item.look === undefined ? 'text' : item.look })
          : lookOf(item)
      const label = item.label === undefined || item.label === '' ? null : math(item.label)
      if (label) named.push(plainText(label))
      /** Puts the item's label near a point of the drawing, pushed away by (dx, dy). */
      const labelAt = (p, dx, dy, anchor) => {
        if (!label) return
        if (isPoint(item.labelAt))
          word(label, fr.at(item.labelAt), {
            anchor: 'middle',
            look: item.look,
            opacity: item.opacity
          })
        else
          word(label, p, {
            anchor: anchor || 'start',
            look: item.look,
            dx,
            dy,
            opacity: item.opacity
          })
      }
      if (kind === 'warp') back += warpLines(item, fr, step)
      else if (kind === 'area') {
        const base = item.base === undefined ? 0 : item.base
        const below = typeof base === 'function' ? base : () => base
        const a = Math.max(fr.xr[0] - 1, item.from === undefined ? fr.xr[0] : item.from)
        const b = Math.min(fr.xr[1] + 1, item.to === undefined ? fr.xr[1] : item.to)
        if (b > a) {
          const top = LC.motion.sample(item.area, a, b, 160)
          const under = LC.motion.sample(below, a, b, 160).reverse()
          if (top.length > 1 && under.length > 1)
            back +=
              '<path d="' +
              LC.motion.path(pts(fr, [...top, ...under]), true) +
              '" fill="' +
              look.soft +
              '" stroke="none"' +
              faded(item) +
              '/>'
          labelAt(
            fr.at([(a + b) / 2, (item.area((a + b) / 2) + below((a + b) / 2)) / 2]),
            0,
            5,
            'middle'
          )
        }
      } else if (kind === 'bars') {
        const base = item.base === undefined ? 0 : item.base
        let d = ''
        for (const bar of item.bars) {
          const [x0, x1, h] = bar
          if (![x0, x1, h].every(Number.isFinite)) continue
          const [p0, p1] = [fr.at([x0, base]), fr.at([x1, h])]
          d +=
            'M' +
            num(p0[0]) +
            ' ' +
            num(p0[1]) +
            ' H' +
            num(p1[0]) +
            ' V' +
            num(p1[1]) +
            ' H' +
            num(p0[0]) +
            ' Z '
        }
        body += '<path d="' + d + '" fill="' + look.soft + '" ' + stroke(look, item, 1) + '/>'
      } else if (kind === 'fn') {
        if (typeof item.fn !== 'function') throw new Error('fn is a function of x')
        const pieces = fnPieces(item.fn, item, fr)
        for (const piece of pieces)
          body += '<path d="' + LC.motion.path(pts(fr, piece)) + '" ' + stroke(look, item) + '/>'
        const last = pieces.length ? pieces[pieces.length - 1] : null
        if (last) {
          // The name sits above the curve near its right end, on the side away from the way it
          // runs, so the words never lie across the line.
          const inView = last.filter((p) => p[1] >= fr.yr[0] && p[1] <= fr.yr[1])
          const seen = inView.length > 1 ? inView : last
          const k = Math.max(1, Math.round((seen.length - 1) * 0.86))
          const [a, b] = [fr.at(seen[k - 1]), fr.at(seen[k])]
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          const [tx, ty] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
          // The normal that points up the screen.
          const [nx, ny] = ty <= 0 ? [ty, -tx] : [-ty, tx]
          const rising = ty < -0.15
          const falling = ty > 0.15
          labelAt(
            b,
            nx * 10,
            ny * 10 + (ny > -0.5 ? 0 : -2),
            rising ? 'end' : falling ? 'start' : 'middle'
          )
        }
      } else if (kind === 'curve') {
        const list = (item.curve || []).filter(isPoint)
        if (list.length > 1) {
          const px = pts(fr, list)
          const d = item.smooth
            ? LC.motion.smooth(px, item.closed)
            : LC.motion.path(px, item.closed)
          if (item.fill)
            body +=
              '<path d="' + d + '" fill="' + look.soft + '" stroke="none"' + faded(item) + '/>'
          if (item.fade) {
            // A trace: the oldest part faintest, so the eye follows where it is going.
            const parts = 14
            const per = Math.max(1, Math.ceil((px.length - 1) / parts))
            for (let i = 0, k = 0; i < px.length - 1; i += per, k++) {
              const bit = px.slice(i, Math.min(px.length, i + per + 1))
              const share = (k + 1) / Math.ceil((px.length - 1) / per)
              body +=
                '<path d="' +
                LC.motion.path(bit) +
                '" ' +
                stroke(look, {
                  dash: item.dash,
                  opacity: (item.opacity === undefined ? 1 : item.opacity) * (0.12 + 0.88 * share)
                }) +
                '/>'
            }
          } else body += '<path d="' + d + '" ' + stroke(look, item) + '/>'
          labelAt(px[px.length - 1], 8, -8)
        }
      } else if (kind === 'line') {
        let [a, b] = item.line
        if (!isPoint(a) || !isPoint(b)) throw new Error('A line is [[x1, y1], [x2, y2]]')
        if (item.through && (a[0] !== b[0] || a[1] !== b[1])) {
          // Stretched across the whole picture, both ways.
          const far = 4 * Math.max(fr.xr[1] - fr.xr[0], fr.yr[1] - fr.yr[0])
          const len = Math.hypot(b[0] - a[0], b[1] - a[1])
          const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
          ;[a, b] = [
            [a[0] - ux * far, a[1] - uy * far],
            [a[0] + ux * far, a[1] + uy * far]
          ]
          body += '<path d="' + LC.motion.path(pts(fr, [a, b])) + '" ' + stroke(look, item) + '/>'
          labelAt(fr.at(item.line[1]), 8, -8)
        } else {
          body += '<path d="' + LC.motion.path(pts(fr, [a, b])) + '" ' + stroke(look, item) + '/>'
          labelAt(fr.at(b), 8, -8)
        }
      } else if (kind === 'circle') {
        if (!isPoint(item.circle)) throw new Error('A circle is { circle: [x, y], r }')
        const [cx, cy] = fr.at(item.circle)
        const r = item.r === undefined ? 1 : item.r
        body +=
          '<ellipse cx="' +
          num(cx) +
          '" cy="' +
          num(cy) +
          '" rx="' +
          num(Math.abs(r * fr.ux)) +
          '" ry="' +
          num(Math.abs(r * fr.uy)) +
          '" ' +
          stroke(look, item, item.width) +
          (item.fill ? ' style="fill:' + look.soft + '"' : '') +
          '/>'
        labelAt(fr.at([item.circle[0] + r * 0.72, item.circle[1] + r * 0.72]), 6, -6)
      } else if (kind === 'angle') {
        if (!isPoint(item.angle)) throw new Error('An angle is { angle: [x, y], from, to }')
        const r = item.r === undefined ? 0.6 : item.r
        const a0 = item.from === undefined ? 0 : item.from
        const a1 = item.to === undefined ? 0 : item.to
        const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) * 12))
        const list = []
        for (let i = 0; i <= n; i++) {
          const a = a0 + ((a1 - a0) * i) / n
          list.push(fr.at([item.angle[0] + Math.cos(a) * r, item.angle[1] + Math.sin(a) * r]))
        }
        body += '<path d="' + LC.motion.path(list) + '" ' + stroke(look, item, 1.5) + '/>'
        const mid = (a0 + a1) / 2
        const [c, sn] = [Math.cos(mid), Math.sin(mid)]
        const edge = fr.at([item.angle[0] + c * r, item.angle[1] + sn * r])
        labelAt(edge, c * 8, -sn * 8 + 5, c > 0.35 ? 'start' : c < -0.35 ? 'end' : 'middle')
      } else if (kind === 'spring') {
        const [a, b] = item.spring
        if (!isPoint(a) || !isPoint(b)) throw new Error('A spring is [[x1, y1], [x2, y2]]')
        const list = spring(a, b, item, fr)
        body += '<path d="' + LC.motion.path(list) + '" ' + stroke(look, item, 1.75) + '/>'
        labelAt(fr.at(LC.motion.mix(a, b, 0.5)), 12, -10)
      } else if (kind === 'vector') {
        const from = item.from === undefined ? [0, 0] : item.from
        const tip = item.vector
        if (!isPoint(from) || !isPoint(tip))
          throw new Error('A vector is { vector: [x, y], from: [x, y] }')
        const [a, b] = [fr.at(from), fr.at(tip)]
        const len = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (len > 0.5) {
          const { shaft, head } = arrowHead(a, b, look, item)
          body += '<path d="' + LC.motion.path([a, shaft]) + '" ' + stroke(look, item) + '/>' + head
          // The name goes a little past the tip, the way the arrow points.
          const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
          labelAt(
            [b[0] + ux * 15, b[1] + uy * 15 + 5],
            0,
            0,
            ux > 0.35 ? 'start' : ux < -0.35 ? 'end' : 'middle'
          )
        }
      } else if (kind === 'dots') {
        const r = item.r === undefined ? 3 : item.r
        for (const p of item.dots || [])
          if (isPoint(p)) {
            const [x, y] = fr.at(p)
            body +=
              '<circle cx="' +
              num(x) +
              '" cy="' +
              num(y) +
              '" r="' +
              r +
              '" fill="' +
              look.ink +
              '"' +
              faded(item) +
              '/>'
          }
      } else if (kind === 'dot') {
        if (!isPoint(item.dot)) throw new Error('A dot is { dot: [x, y] }')
        const [x, y] = fr.at(item.dot)
        const r = item.r === undefined ? 5 : item.r
        const fill = item.hollow ? 'var(--panel)' : look.ink
        body +=
          '<circle cx="' +
          num(x) +
          '" cy="' +
          num(y) +
          '" r="' +
          r +
          '" fill="' +
          fill +
          '" stroke="' +
          look.ink +
          '" stroke-width="2"' +
          faded(item) +
          '/>'
        if (item.drag) {
          const names = (Array.isArray(item.drag) ? item.drag : [item.drag]).map((n) =>
            n ? String(n) : ''
          )
          // A larger ring to catch the pointer, and a halo that says it can be moved.
          body +=
            '<circle class="lc-grab" data-drag="' +
            escape(names.join(',')).replace(/"/g, '&quot;') +
            '" cx="' +
            num(x) +
            '" cy="' +
            num(y) +
            '" r="13" fill="transparent" stroke="' +
            look.ink +
            '" stroke-width="1" stroke-dasharray="2 4"/>'
        }
        // Past the ring of a point that can be dragged, so its name never sits on it.
        const reach = item.drag ? 15 : r + 2
        blocks.push([x - reach, y - reach, x + reach, y + reach])
        labelAt([x, y], reach + 2, item.drag ? -reach : -9)
      } else if (kind === 'text') {
        if (!isPoint(item.at)) throw new Error('A text item is { text: "words", at: [x, y] }')
        word(math(item.text), fr.at(item.at), {
          anchor: item.anchor || 'middle',
          look: item.look === undefined ? 'text' : item.look,
          size: item.size,
          opacity: item.opacity
        })
      }
    }

    // Words last, over everything, kept inside the edges and off each other.
    let text = ''
    const placed = blocks.slice()
    for (const w of words) {
      const size = w.tick ? 11 : w.size === undefined ? 14 : w.size
      const width = textWidth(w.markup, size)
      let x = w.p[0] + (w.dx || 0)
      let y = w.p[1] + (w.dy || 0)
      const anchor = w.anchor || 'start'
      const leftEdge = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2
      if (leftEdge < 3) x += 3 - leftEdge
      if (leftEdge + width > fr.W - 3) x -= leftEdge + width - (fr.W - 3)
      // A raised or lowered part reaches beyond the line's usual height.
      const up = w.markup.includes('"super"') ? size * 0.45 : 0
      const down = w.markup.includes('"sub"') ? size * 0.3 : 0
      const fit = (v) => Math.max(size + 1 + up, Math.min(fr.H - 4 - down, v))
      y = fit(y)
      // A name that would lie on words already placed moves up a line, or down if it can't.
      const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2
      const box = (v) => [left, v - size * 0.8 - up, left + width, v + size * 0.25 + down]
      const hits = (b) =>
        placed.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3])
      if (!w.tick && hits(box(y))) {
        const tries = [-1, 1, -2, 2].map((k) => fit(y + k * (size + 3)))
        const free = tries.find((v) => !hits(box(v)))
        if (free !== undefined) y = free
      }
      placed.push(box(y))
      const ink = w.tick
        ? 'var(--muted)'
        : lookOf({ look: w.look === undefined ? 'text' : w.look }).ink
      text +=
        '<text x="' +
        num(x) +
        '" y="' +
        num(y) +
        '" font-size="' +
        size +
        '" text-anchor="' +
        anchor +
        '" fill="' +
        ink +
        '"' +
        (w.tick ? ' class="lc-tick"' : ' class="lc-word"') +
        faded(w) +
        '>' +
        w.markup +
        '</text>'
    }

    // What lies behind ends at the plane's edge; lines and dots on top may reach a little past
    // it, so a dot on the edge stays round.
    const rect = (name, m) =>
      '<clipPath id="' +
      id +
      name +
      '"><rect x="' +
      num(fr.pad.l - m) +
      '" y="' +
      num(fr.pad.t - m) +
      '" width="' +
      num(fr.pw + 2 * m) +
      '" height="' +
      num(fr.ph + 2 * m) +
      '"/></clipPath>'
    const inner =
      '<defs>' +
      rect('-back', 0) +
      rect('-body', 6) +
      '</defs>' +
      '<g clip-path="url(#' +
      id +
      '-back)">' +
      back +
      '</g>' +
      marks +
      '<g clip-path="url(#' +
      id +
      '-body)">' +
      body +
      '</g>' +
      text
    return { inner, fr, named }
  }

  /** One part for both: the plane has axes and a grid, the scene has neither. */
  const part = (axes) => (host) => {
    host.classList.add('lc-own', 'lc-plot')
    const svg = LC.svg('svg', { width: '100%', role: 'img' })
    host.append(svg)
    const id = LC.id()
    let fr = null
    let last = null
    let held = null
    let data = null
    /** A graph beside another picture waits to be matched to it before it is shown. */
    let waiting = null
    const toUnits = (e) => {
      if (!fr) return null
      // The drawing may sit inside a larger box (fitted to the window), so ask the browser.
      const m = svg.getScreenCTM && svg.getScreenCTM()
      if (m && svg.createSVGPoint) {
        const q = svg.createSVGPoint()
        q.x = e.clientX
        q.y = e.clientY
        const p = q.matrixTransform(m.inverse())
        return fr.back([p.x, p.y])
      }
      const box = svg.getBoundingClientRect()
      if (!(box.width > 0) || !(box.height > 0)) return null
      return fr.back([
        ((e.clientX - box.left) * fr.W) / box.width,
        ((e.clientY - box.top) * fr.H) / box.height
      ])
    }
    const follow = (e) => {
      const at = held && toUnits(e)
      if (!at) return
      const patch = {}
      if (held[0]) patch[held[0]] = at[0]
      if (held[1]) patch[held[1]] = at[1]
      if (LC.change) LC.change(patch)
    }
    svg.addEventListener('pointerdown', (e) => {
      const grab = e.target && e.target.closest ? e.target.closest('[data-drag]') : null
      if (!grab || held) return
      held = grab.getAttribute('data-drag').split(',')
      host.dataset.dragging = ''
      if (svg.setPointerCapture && e.pointerId !== undefined) {
        try {
          svg.setPointerCapture(e.pointerId)
        } catch {
          // A pointer the browser no longer knows: the drag still follows moves over the svg.
        }
      }
      e.preventDefault()
      follow(e)
    })
    svg.addEventListener('pointermove', follow)
    const letGo = () => {
      held = null
      delete host.dataset.dragging
    }
    svg.addEventListener('pointerup', letGo)
    svg.addEventListener('pointercancel', letGo)
    const show = (out) => {
      fr = out.fr
      svg.setAttribute('viewBox', '0 0 ' + fr.W + ' ' + fr.H)
      const alt = data.alt
        ? String(data.alt)
        : out.named.length
          ? out.named.join(', ')
          : LC.words.drawing
      if (svg.getAttribute('aria-label') !== alt) svg.setAttribute('aria-label', alt)
      if (out.inner !== last) {
        last = out.inner
        svg.innerHTML = out.inner
      }
    }
    return {
      update: (d) => {
        data = d || {}
        const out = build(data, axes, id)
        const beside = host.parentElement && host.parentElement.classList.contains('lc-side')
        if (out.fr.free && beside) {
          fr = out.fr
          waiting = out
        } else show(out)
      },
      /** The frame as drawn, for the pictures beside it. */
      frame: () => (waiting ? null : fr),
      /**
       * Called once every part is drawn. A stretchable graph beside a picture whose units are
       * true takes that picture's height; with the same y range, also its top and its unit, so a
       * height carried across on a dashed line lands at the same height in the graph.
       */
      settle: (all) => {
        if (!waiting) return
        const out = waiting
        waiting = null
        const other = all
          .map((p) => (p.host !== host && p.frame ? p.frame() : null))
          .find((f) => f && !f.free)
        if (!other) return show(out)
        const k = W / other.W
        const same = other.yr[0] === out.fr.yr[0] && other.yr[1] === out.fr.yr[1]
        const fit = same
          ? { top: other.pad.t * k, ph: other.ph * k, bottom: other.pad.b * k }
          : { H: other.H * k }
        show(build(data, axes, id, fit))
      }
    }
  }
  LC.parts.plane = part(true)
  LC.parts.scene = part(false)

  LC.plot = {
    math,
    apply,
    det,
    turn,
    polar,
    cmul,
    slope,
    tangent,
    riemann,
    integral,
    fourier,
    epicycles,
    along,
    regular,
    ring,
    seeded,
    bounce
  }
  window.plot = LC.plot
})()
