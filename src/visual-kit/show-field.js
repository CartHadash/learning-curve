/*
 * Blocks for fields and maps on a canvas (see show.js): field lines, a swarm of specks carried
 * by any velocity field, a colour map of any f(x, y), the domain colouring of a complex function,
 * and point charges. Helpers on `show`: the field of point charges, a complex function read from
 * text, and the order of a zero or pole.
 */
;(() => {
  'use strict'
  const LC = window.LC
  const S = LC.canvas
  const B = S.blocks
  const show = LC.show
  const TAU = Math.PI * 2
  const SHADES = 24

  // ---------- Helpers ----------

  /**
   * The field of point charges { at: [x, y], q }: each pushes away along the line from it (pulls,
   * if q is negative) as q over distance squared. A function (x, y) => [u, v].
   */
  show.charges = (list) => {
    if (!Array.isArray(list) || !list.length || list.length > 24)
      S.fail('show.charges', 'takes a list of 1 to 24 charges, each { at: [x, y], q }')
    list.forEach((c, i) => {
      if (!c || !S.point(c.at) || !S.finite(c.q))
        S.fail('show.charges', 'charge ' + (i + 1) + ' needs at: [x, y] and a number q')
    })
    return (x, y) => {
      let u = 0
      let v = 0
      for (const c of list) {
        const dx = x - c.at[0]
        const dy = y - c.at[1]
        const r2 = dx * dx + dy * dy
        const k = c.q / (r2 * Math.sqrt(r2))
        u += k * dx
        v += k * dy
      }
      return [u, v]
    }
  }

  /** A field's value as a pair of numbers, or nothing where it has none (at a charge). */
  const value = (field, x, y) => {
    const v = field(x, y)
    return Array.isArray(v) && isFinite(v[0]) && isFinite(v[1]) ? v : null
  }
  /** How strong a field usually is in view, so weak and strong read alike for any units. */
  const typical = (pen, field) => {
    const all = []
    for (let i = 0; i < 24; i++)
      for (let j = 0; j < 16; j++) {
        const v = value(
          field,
          pen.x[0] + ((i + 0.5) / 24) * (pen.x[1] - pen.x[0]),
          pen.y[0] + ((j + 0.5) / 16) * (pen.y[1] - pen.y[0])
        )
        const m = v ? Math.hypot(v[0], v[1]) : 0
        if (m > 0) all.push(m)
      }
    all.sort((a, b) => a - b)
    return all.length ? all[Math.floor(all.length / 2)] : 1
  }
  /** Strength from 0 to 1 on a log scale round the typical value. */
  const toneOf = (mid) => (m) => Math.max(0, Math.min(1, (Math.log10(m / mid + 1e-12) + 1.2) / 2.6))

  // ---------- Field lines ----------

  /**
   * Lines that follow a field, coloured by its strength (or one colour). Start them `from` points
   * (both ways), or round `charges` (out of the positive ones, into the negative ones). Arrows
   * show the direction; a still always has them.
   */
  B.fieldLines = function (field, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (typeof field !== 'function') S.fail('pen.fieldLines', 'needs a field: (x, y) => [u, v]')
    const span = this.x[1] - this.x[0]
    const charges = opt.charges || []
    const near = span * 0.012
    const mid = typical(this, field)
    const tone = toneOf(mid)
    const steps = opt.steps || 600
    const stream = (p, dir) => {
      const pts = [[p[0], p[1], 0]]
      let [x, y] = p
      const h = span * 0.005 * dir
      for (let i = 0; i < steps; i++) {
        const a = value(field, x, y)
        const m = a ? Math.hypot(a[0], a[1]) : 0
        if (!(m > 0)) break
        const b = value(field, x + (h * a[0]) / m / 2, y + (h * a[1]) / m / 2)
        const m2 = b ? Math.hypot(b[0], b[1]) : 0
        if (!(m2 > 0)) break
        x += (h * b[0]) / m2
        y += (h * b[1]) / m2
        pts.push([x, y, tone(m2)])
        if (x < this.x[0] - span * 0.1 || x > this.x[1] + span * 0.1) break
        if (y < this.y[0] - span * 0.1 || y > this.y[1] + span * 0.1) break
        if (charges.some((c) => c.q * dir < 0 && Math.hypot(x - c.at[0], y - c.at[1]) < near)) break
      }
      return pts
    }
    let lines
    if (opt.from) {
      lines = opt.from.flatMap((p) =>
        opt.dir ? [stream(p, opt.dir)] : [stream(p, 1), stream(p, -1)]
      )
    } else if (charges.length) {
      const big = Math.max(...charges.map((c) => Math.abs(c.q)))
      const sources = charges.filter((c) => c.q > 0)
      lines = (sources.length ? sources : charges).flatMap((c) => {
        const n = Math.max(6, Math.round((opt.count || 14) * Math.sqrt(Math.abs(c.q) / big)))
        return Array.from({ length: n }, (_, i) => {
          const a = (i / n) * TAU + 0.13
          const p = [c.at[0] + span * 0.015 * Math.cos(a), c.at[1] + span * 0.015 * Math.sin(a)]
          return stream(p, c.q > 0 ? 1 : -1)
        })
      })
    } else {
      // No starts given: an even grid of them.
      lines = []
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 5; j++) {
          const p = [
            this.x[0] + ((i + 0.5) / 8) * span,
            this.y[0] + ((j + 0.5) / 5) * (this.y[1] - this.y[0])
          ]
          lines.push(stream(p, 1), stream(p, -1))
        }
    }
    if (!ctx) return lines
    const k = this.k
    const one = opt.color === undefined ? null : S.colour(this, opt.color)
    const alpha =
      opt.alpha === undefined ? (this.reduced ? 0.9 : this.dark ? 0.55 : 0.5) : opt.alpha
    const shades = Array.from({ length: SHADES }, (_, i) =>
      S.heat(i / (SHADES - 1), this.dark, alpha)
    )
    ctx.save()
    ctx.globalAlpha = one ? alpha : 1
    ctx.lineWidth = (opt.width || (this.reduced ? 1.4 : 1.15)) * k
    for (const pts of lines) {
      for (let i = 1; i < pts.length; i++) {
        ctx.strokeStyle = one || shades[Math.round(pts[i][2] * (SHADES - 1))]
        ctx.beginPath()
        ctx.moveTo(...this.at(pts[i - 1]))
        ctx.lineTo(...this.at(pts[i]))
        ctx.stroke()
      }
      if ((opt.arrows || this.reduced) && pts.length > 30) {
        const m = Math.floor(pts.length / 2)
        const a = this.at(pts[m - 2])
        const b = this.at(pts[m])
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
        const r = 6 * k
        ctx.fillStyle = one || shades[Math.round(pts[m][2] * (SHADES - 1))]
        ctx.beginPath()
        ctx.moveTo(b[0] + r * Math.cos(ang), b[1] + r * Math.sin(ang))
        ctx.lineTo(b[0] + r * Math.cos(ang + 2.5), b[1] + r * Math.sin(ang + 2.5))
        ctx.lineTo(b[0] + r * Math.cos(ang - 2.5), b[1] + r * Math.sin(ang - 2.5))
        ctx.fill()
      }
    }
    ctx.restore()
    return lines
  }

  // ---------- A swarm ----------

  /**
   * Thousands of specks carried along a velocity field, leaving trails that fade, faint where the
   * field is weak and bright where it is strong. It keeps its specks from frame to frame under its
   * name. New specks appear anywhere, and some `from` given points; they vanish at `into` points.
   * With Reduce Motion it is a still dusting of specks.
   */
  B.swarm = function (name, field, o) {
    const opt = o || {}
    if (typeof name !== 'string') S.fail('pen.swarm', 'needs a name, then a field (x, y) => [u, v]')
    if (typeof field !== 'function') S.fail('pen.swarm', 'needs a field: (x, y) => [u, v]')
    const count = opt.count === undefined ? 3000 : opt.count
    if (!Number.isInteger(count) || count < 100 || count > 6000)
      S.fail('pen.swarm', 'count is a whole number from 100 to 6000')
    const ctx = this.ctx
    if (!ctx) return this
    const X = this.x
    const Y = this.y
    const span = X[1] - X[0]
    const st = this.stage
    const keep = (st.keep['swarm:' + name] = st.keep['swarm:' + name] || {})
    const mid = typical(this, field)
    const tone = toneOf(mid)
    const from = opt.from || []
    const into = opt.into || []
    if (this.reduced) {
      const rnd = window.plot.seeded(11)
      const shades = Array.from({ length: SHADES }, (_, i) =>
        S.heat(i / (SHADES - 1), this.dark, (this.dark ? 0.35 : 0.45) + (0.55 * i) / (SHADES - 1))
      )
      for (let i = 0; i < Math.min(count, 1400); i++) {
        const x = X[0] + rnd() * span
        const y = Y[0] + rnd() * (Y[1] - Y[0])
        const v = value(field, x, y)
        const q = this.at([x, y])
        ctx.fillStyle = shades[Math.round(tone(v ? Math.hypot(v[0], v[1]) : 0) * (SHADES - 1))]
        ctx.fillRect(q[0] - 0.8 * this.k, q[1] - 0.8 * this.k, 1.6 * this.k, 1.6 * this.k)
      }
      return this
    }
    st.live = true
    const W = Math.round(st.w * st.dpr)
    const H = Math.round(st.h * st.dpr)
    if (!keep.canvas) keep.canvas = document.createElement('canvas')
    const off = keep.canvas
    const tx = off.getContext('2d')
    const sized = off.width !== W || off.height !== H
    if (sized) {
      off.width = W
      off.height = H
    }
    tx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0)
    const { dt, restart } = S.clock(keep, { step: this.step, t: this.t })
    const spawn = (i, first) => {
      const p = keep.ps
      const rnd = keep.rnd
      const o4 = i * 4
      if (from.length && rnd() < 0.12) {
        const c = from[Math.floor(rnd() * from.length)]
        const a = rnd() * TAU
        p[o4] = c[0] + span * 0.018 * Math.cos(a)
        p[o4 + 1] = c[1] + span * 0.018 * Math.sin(a)
      } else {
        p[o4] = X[0] + rnd() * span
        p[o4 + 1] = Y[0] + rnd() * (Y[1] - Y[0])
      }
      p[o4 + 3] = 1.5 + rnd() * 3
      p[o4 + 2] = first ? rnd() * p[o4 + 3] : 0
    }
    if (!keep.ps || restart || keep.ps.length !== count * 4) {
      keep.rnd = window.plot.seeded(7)
      keep.ps = new Float32Array(count * 4) // x, y, age, life
      for (let i = 0; i < count; i++) spawn(i, true)
      tx.clearRect(0, 0, st.w, st.h)
    }
    if (dt > 0) {
      tx.save()
      tx.globalCompositeOperation = 'destination-out'
      tx.fillStyle = 'rgba(0, 0, 0, ' + (1 - Math.exp(-dt * (opt.fade || 7))) + ')'
      tx.fillRect(0, 0, st.w, st.h)
      tx.restore()
    }
    const buckets = Array.from({ length: SHADES }, () => [])
    const vmax = span * (opt.speed || 0.17)
    const sink = span * 0.011
    const ps = keep.ps
    for (let i = 0; i < count; i++) {
      const o4 = i * 4
      const x = ps[o4]
      const y = ps[o4 + 1]
      const v = value(field, x, y) || [0, 0]
      const m = Math.hypot(v[0], v[1]) || 1e-12
      const speed = vmax * (m / (m + mid))
      const nx = x + (v[0] / m) * speed * dt
      const ny = y + (v[1] / m) * speed * dt
      ps[o4] = nx
      ps[o4 + 1] = ny
      ps[o4 + 2] += dt
      buckets[Math.round(tone(m) * (SHADES - 1))].push(x, y, nx, ny)
      const sunk = into.some((c) => Math.hypot(nx - c[0], ny - c[1]) < sink)
      if (ps[o4 + 2] > ps[o4 + 3] || sunk || nx < X[0] || nx > X[1] || ny < Y[0] || ny > Y[1])
        spawn(i, false)
    }
    tx.save()
    tx.globalCompositeOperation = this.dark ? 'lighter' : 'source-over'
    tx.lineWidth = 1.25 * this.k
    tx.lineCap = 'round'
    buckets.forEach((b, j) => {
      if (!b.length) return
      tx.strokeStyle = S.heat(
        j / (SHADES - 1),
        this.dark,
        (this.dark ? 0.2 : 0.3) + (0.7 * j) / (SHADES - 1)
      )
      tx.beginPath()
      for (let i = 0; i < b.length; i += 4) {
        const a = this.at([b[i], b[i + 1]])
        const z = this.at([b[i + 2], b[i + 3]])
        tx.moveTo(a[0], a[1])
        tx.lineTo(z[0] + 0.01, z[1])
      }
      tx.stroke()
    })
    tx.restore()
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(off, 0, 0)
    ctx.restore()
    return this
  }

  // ---------- Colour maps ----------

  /** How many points a map may colour: more for a still, fewer when it is redrawn every frame. */
  const budget = (pen) => (pen.stage.kind === 'watch' || pen.stage.moving ? 120000 : 900000)
  /** Colours every point of the picture with colourAt(x, y) → [r, g, b], at a resolution it can afford. */
  const map = (pen, colourAt) => {
    const ctx = pen.ctx
    const st = pen.stage
    const full = [Math.round(st.w * st.dpr), Math.round(st.h * st.dpr)]
    const shrink = Math.min(1, Math.sqrt(budget(pen) / (full[0] * full[1])))
    const W = Math.max(1, Math.round(full[0] * shrink))
    const H = Math.max(1, Math.round(full[1] * shrink))
    const img = ctx.createImageData(W, H)
    const d = img.data
    for (let j = 0; j < H; j++) {
      const y = pen.y[1] - ((j + 0.5) / H) * (pen.y[1] - pen.y[0])
      for (let i = 0; i < W; i++) {
        const c = colourAt(pen.x[0] + ((i + 0.5) / W) * (pen.x[1] - pen.x[0]), y)
        const o = (j * W + i) * 4
        d[o] = c[0]
        d[o + 1] = c[1]
        d[o + 2] = c[2]
        d[o + 3] = c[3] === undefined ? 255 : c[3]
      }
    }
    const off = document.createElement('canvas')
    off.width = W
    off.height = H
    off.getContext('2d').putImageData(img, 0, 0)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(off, 0, 0, full[0], full[1])
    ctx.restore()
  }

  /**
   * A colour map of f(x, y), low to high on the strip the key shows. `from` and `to` fix the ends
   * of the strip; left out, they are the lowest and highest values in view.
   */
  B.heatmap = function (f, o) {
    const opt = o || {}
    if (typeof f !== 'function') S.fail('pen.heatmap', 'needs a function (x, y) => number')
    if (!this.ctx) return this
    let lo = opt.from
    let hi = opt.to
    if (lo === undefined || hi === undefined) {
      const seen = []
      for (let i = 0; i <= 40; i++)
        for (let j = 0; j <= 28; j++) {
          const v = f(
            this.x[0] + (i / 40) * (this.x[1] - this.x[0]),
            this.y[0] + (j / 28) * (this.y[1] - this.y[0])
          )
          if (isFinite(v)) seen.push(v)
        }
      if (lo === undefined) lo = seen.length ? Math.min(...seen) : 0
      if (hi === undefined) hi = seen.length ? Math.max(...seen) : 1
    }
    const spread = hi - lo || 1
    const alpha = Math.round(255 * (opt.alpha === undefined ? 1 : opt.alpha))
    map(this, (x, y) => {
      const v = f(x, y)
      if (!isFinite(v)) return [0, 0, 0, 0]
      return [...S.heatRgb((v - lo) / spread, this.dark), alpha]
    })
    return this
  }

  // ---------- Complex functions ----------

  const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
  const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
  const div = (a, b) => {
    const d = b[0] * b[0] + b[1] * b[1]
    if (d === 0) return [Infinity, 0]
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]
  }
  const exp = (a) => {
    const r = Math.exp(a[0])
    return [r * Math.cos(a[1]), r * Math.sin(a[1])]
  }
  const log = (a) => [Math.log(Math.hypot(a[0], a[1])), Math.atan2(a[1], a[0])]
  const pow = (a, b) => {
    // A whole power is multiplied out, so z^3 is exact and 0^2 is 0.
    if (b[1] === 0 && Number.isInteger(b[0]) && Math.abs(b[0]) <= 64) {
      let out = [1, 0]
      let base = a
      let n = Math.abs(b[0])
      while (n) {
        if (n & 1) out = mul(out, base)
        base = mul(base, base)
        n >>= 1
      }
      return b[0] < 0 ? div([1, 0], out) : out
    }
    if (a[0] === 0 && a[1] === 0) return [0, 0]
    return exp(mul(b, log(a)))
  }
  const sin = (a) => [Math.sin(a[0]) * Math.cosh(a[1]), Math.cos(a[0]) * Math.sinh(a[1])]
  const cos = (a) => [Math.cos(a[0]) * Math.cosh(a[1]), -Math.sin(a[0]) * Math.sinh(a[1])]
  const sinh = (a) => [Math.sinh(a[0]) * Math.cos(a[1]), Math.cosh(a[0]) * Math.sin(a[1])]
  const cosh = (a) => [Math.cosh(a[0]) * Math.cos(a[1]), Math.sinh(a[0]) * Math.sin(a[1])]
  const FUNCTIONS = {
    exp,
    log,
    sqrt: (a) => pow(a, [0.5, 0]),
    sin,
    cos,
    tan: (a) => div(sin(a), cos(a)),
    sinh,
    cosh,
    tanh: (a) => div(sinh(a), cosh(a)),
    conj: (a) => [a[0], -a[1]]
  }
  const CONSTANTS = { i: [0, 1], pi: [Math.PI, 0], e: [Math.E, 0] }
  const MAX_LENGTH = 200
  const NAMES = 'z, i, pi, e and ' + Object.keys(FUNCTIONS).join(', ')

  /**
   * A complex function written as text, such as "(z^3 - 1) / z^2", as a function from [x, y] to
   * [re, im]. It knows z, i, pi, e, numbers, + - * / ^, brackets, things written side by side
   * (2z, (z - 1)(z + 1)) and the functions in FUNCTIONS. Nothing in the text is run as code.
   */
  show.complex = (text) => {
    const fail = (problem) => S.fail('show.complex', problem)
    if (typeof text !== 'string' || !text.trim())
      fail('takes the function as text, such as "(z^3 - 1) / z^2"')
    if (text.length > MAX_LENGTH) fail('the function is longer than ' + MAX_LENGTH + ' characters')
    const src = text
      .replace(/\*\*/g, '^')
      .replace(/[−–]/g, '-')
      .replace(/[·×]/g, '*')
      .replace(/π/g, 'pi')
    const tokens = []
    const TOKEN = /\s*(?:(\d+\.?\d*|\.\d+)|([a-zA-Z]+)|([-+*/^()]))/y
    let at = 0
    while (at < src.length && !/^\s*$/.test(src.slice(at))) {
      TOKEN.lastIndex = at
      const m = TOKEN.exec(src)
      if (!m) fail('it has "' + src.slice(at).trim()[0] + '", which it cannot read')
      at = TOKEN.lastIndex
      tokens.push(m[1] ? { num: Number(m[1]) } : m[2] ? { name: m[2] } : { op: m[3] })
    }
    let i = 0
    const isOp = (t, op) => !!t && t.op === op
    const startsAtom = (t) => !!t && (t.num !== undefined || !!t.name || t.op === '(')
    const closed = () => {
      if (!isOp(tokens[i++], ')')) fail('it has a bracket that is never closed')
    }
    const expr = () => {
      let left = term()
      while (isOp(tokens[i], '+') || isOp(tokens[i], '-')) {
        const plus = tokens[i++].op === '+'
        const right = term()
        const a = left
        left = plus ? (z) => add(a(z), right(z)) : (z) => sub(a(z), right(z))
      }
      return left
    }
    const term = () => {
      let left = unary()
      for (;;) {
        const t = tokens[i]
        const a = left
        if (isOp(t, '*') || isOp(t, '/')) {
          i++
          const right = unary()
          left = t.op === '*' ? (z) => mul(a(z), right(z)) : (z) => div(a(z), right(z))
        } else if (startsAtom(t)) {
          const right = power()
          left = (z) => mul(a(z), right(z))
        } else return left
      }
    }
    const unary = () => {
      if (isOp(tokens[i], '-')) {
        i++
        const a = unary()
        // 0 - v, not -v: a minus zero would put -1 on the far side of the cut, and sqrt(-1) at -i.
        return (z) => {
          const v = a(z)
          return [0 - v[0], 0 - v[1]]
        }
      }
      if (isOp(tokens[i], '+')) {
        i++
        return unary()
      }
      return power()
    }
    const power = () => {
      const base = atom()
      if (!isOp(tokens[i], '^')) return base
      i++
      const ex = unary()
      return (z) => pow(base(z), ex(z))
    }
    const atom = () => {
      const t = tokens[i++]
      if (!t) fail('it ends too soon')
      if (t.num !== undefined) {
        const v = [t.num, 0]
        return () => v
      }
      if (t.op === '(') {
        const inner = expr()
        closed()
        return inner
      }
      if (t.name === 'z') return (z) => z
      if (t.name && Object.hasOwn(CONSTANTS, t.name)) {
        const v = CONSTANTS[t.name]
        return () => v
      }
      if (t.name && Object.hasOwn(FUNCTIONS, t.name)) {
        if (!isOp(tokens[i++], '('))
          fail('it has ' + t.name + ' without brackets: write ' + t.name + '(z)')
        const inner = expr()
        closed()
        const fn = FUNCTIONS[t.name]
        return (z) => fn(inner(z))
      }
      if (t.name) fail('it has "' + t.name + '", which it does not know: it knows ' + NAMES)
      fail('it has "' + t.op + '" where a number, z or a bracket should be')
    }
    const f = expr()
    if (i < tokens.length) fail('it has something extra at the end')
    return (z) => f([z[0], z[1]])
  }

  /**
   * How many times f(z) turns round 0 as z goes once round p: the order of a zero (2 for a double
   * one), minus the order of a pole, 0 for neither.
   */
  show.winding = (f, p, r) => {
    const rad = r === undefined ? 1e-4 : r
    let turns = 0
    let last = null
    for (let j = 0; j <= 96; j++) {
      const a = (j / 96) * TAU
      const v = f([p[0] + rad * Math.cos(a), p[1] + rad * Math.sin(a)])
      const ang = Math.atan2(v[1], v[0])
      if (!isFinite(ang)) return NaN
      if (last !== null) {
        let d = ang - last
        if (d > Math.PI) d -= TAU
        if (d < -Math.PI) d += TAU
        turns += d
      }
      last = ang
    }
    return Math.round(turns / TAU)
  }

  /** OKLCH to sRGB, for a colour wheel that looks even all the way round. */
  const oklchRgb = (L, C, h) => {
    const a = C * Math.cos(h)
    const b = C * Math.sin(h)
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    const lin = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ]
    return lin.map((v) => {
      const c = Math.max(0, Math.min(1, v))
      return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
    })
  }
  const WHEEL = Array.from({ length: 1024 }, (_, i) =>
    oklchRgb(0.72, 0.135, (i / 1024) * TAU + 0.5)
  )
  const ring = (f) => {
    const [r, g, b] = WHEEL[Math.floor((((f % 1) + 1) % 1) * 1023)]
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')'
  }

  /**
   * The domain colouring of a complex function f([x, y]) → [re, im]: the colour is the angle of
   * f(z), the bands its size (each band a doubling), zeros sink to dark and poles flare to white.
   * Draw axes, marks and pen.key({ wheel: true }) on top.
   */
  B.complex = function (f) {
    if (typeof f !== 'function')
      S.fail('pen.complex', 'needs a function from [x, y] to [re, im], such as show.complex("z^2")')
    if (!this.ctx) return this
    const z = [0, 0]
    map(this, (x, y) => {
      z[0] = x
      z[1] = y
      const v = f(z)
      const lm = 0.5 * Math.log(v[0] * v[0] + v[1] * v[1])
      if (!isFinite(lm) || isNaN(v[1])) return lm === -Infinity ? [20, 20, 24] : [255, 255, 255]
      const hue = (((Math.atan2(v[1], v[0]) / TAU) % 1) + 1) % 1
      const [r, g, b] = WHEEL[Math.floor(hue * 1023)]
      const band = (((lm / Math.LN2) % 1) + 1) % 1
      const phase = (hue * 12) % 1
      const edge = Math.min(phase, 1 - phase)
      let s = (0.74 + 0.26 * band) * (edge < 0.012 ? 0.86 : 1)
      const size = (2 / Math.PI) * Math.atan(Math.exp(0.35 * lm)) // 0 at a zero, 1 at a pole
      s *= 0.25 + 0.75 * Math.min(1, size / 0.5)
      const white = Math.max(0, (size - 0.8) / 0.2) ** 1.5
      return [
        r * s + (255 - r * s) * white,
        g * s + (255 - g * s) * white,
        b * s + (255 - b * s) * white
      ]
    })
    this.ring = ring
    return this
  }
  /** The key of a complex map shows the same ring of colours as the map. */
  const key = B.key
  B.key = function (o) {
    return key.call(this, o && o.wheel && this.ring ? { ...o, ring: this.ring } : o)
  }

  // ---------- Charges ----------

  /** A point charge: a soft glow, its sign, and its name underneath (above, if it sits low). */
  B.charge = function (c, o) {
    const opt = o || {}
    const ctx = this.ctx
    if (!c || !S.point(c.at) || !S.finite(c.q))
      S.fail('pen.charge', 'needs { at: [x, y], q, label }')
    if (!ctx) return this
    const [x, y] = this.at(c.at)
    const k = this.k
    const pos = c.q >= 0
    const hue = opt.hue === undefined ? (pos ? 0.08 : 0.62) : opt.hue
    const r = (7 + 3 * Math.sqrt(Math.min(4, Math.abs(c.q)))) * k
    ctx.save()
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2)
    g.addColorStop(0, S.wheel(hue, this.dark, this.dark ? 0.55 : 0.35))
    g.addColorStop(1, S.wheel(hue, this.dark, 0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r * 3.2, 0, TAU)
    ctx.fill()
    ctx.fillStyle = S.wheel(hue, this.dark, 1, this.dark ? -0.05 : 0)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, TAU)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.lineWidth = 2 * k
    ctx.beginPath()
    ctx.moveTo(x - r * 0.45, y)
    ctx.lineTo(x + r * 0.45, y)
    if (pos) {
      ctx.moveTo(x, y - r * 0.45)
      ctx.lineTo(x, y + r * 0.45)
    }
    ctx.stroke()
    ctx.restore()
    if (c.label) {
      const low = y + r + 18 * k > this.h
      this.text(c.label, c.at, { dy: (low ? -1 : 1) * (r / k + 12), weight: 600 })
    }
    return this
  }
})()
