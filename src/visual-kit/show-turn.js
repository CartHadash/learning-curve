/*
 * Blocks for turning things on a canvas (see show.js): a chain of rotating circles, each a colour
 * of its own, whose tip draws a glowing line, and `show.outline` to turn any outline (points, or a
 * simple SVG path) into the evenly spaced points that plot.fourier takes.
 */
;(() => {
  'use strict'
  const LC = window.LC
  const S = LC.canvas
  const B = S.blocks
  const show = LC.show
  const TAU = Math.PI * 2

  const cubic = (a, b, c, d, t) => {
    const u = 1 - t
    return [0, 1].map(
      (k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]
    )
  }
  const quad = (a, b, c, t) => {
    const u = 1 - t
    return [0, 1].map((k) => u * u * a[k] + 2 * u * t * b[k] + t * t * c[k])
  }

  /**
   * The points of an SVG path's d: M, L, H, V, C, S, Q, T and Z, in capitals (to a place) or small
   * letters (by a distance), one closed outline. Its y goes down, as in SVG; the points come back
   * with y going up.
   */
  const fromPath = (d) => {
    const fail = (problem) => S.fail('show.outline', problem)
    const TOKEN = /[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g
    if (d.replace(TOKEN, '').replace(/[\s,]/g, ''))
      fail('the path has something a path cannot hold: use M, L, H, V, C, S, Q, T, Z and numbers')
    const tokens = d.match(TOKEN) || []
    const pts = []
    let i = 0
    let cmd = null
    let cur = [0, 0]
    let start = null
    let ctrl = null // the last control point, for S and T
    const num = () => {
      const v = Number(tokens[i++])
      if (!isFinite(v)) fail('the path ends before its last command has all its numbers')
      return v
    }
    const to = (rel) => {
      const x = num()
      const y = num()
      return rel ? [cur[0] + x, cur[1] + y] : [x, y]
    }
    const mirror = () => (ctrl ? [2 * cur[0] - ctrl[0], 2 * cur[1] - ctrl[1]] : cur)
    const curve = (fn) => {
      for (let k = 1; k <= 24; k++) pts.push(fn(k / 24))
    }
    while (i < tokens.length) {
      if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++]
      else if (!cmd) fail('the path must start with M')
      const rel = cmd === cmd.toLowerCase()
      const C = cmd.toUpperCase()
      if (!start && C !== 'M') fail('the path must start with M')
      if (C === 'M') {
        if (pts.length > 1) fail('an outline is one closed line: give its path only one M')
        cur = start = to(rel)
        pts.push(cur)
        cmd = rel ? 'l' : 'L'
        ctrl = null
      } else if (C === 'L') {
        pts.push((cur = to(rel)))
        ctrl = null
      } else if (C === 'H') {
        pts.push((cur = [rel ? cur[0] + num() : num(), cur[1]]))
        ctrl = null
      } else if (C === 'V') {
        pts.push((cur = [cur[0], rel ? cur[1] + num() : num()]))
        ctrl = null
      } else if (C === 'C' || C === 'S') {
        const a = cur
        const b = C === 'C' ? to(rel) : mirror()
        const c = to(rel)
        const e = to(rel)
        curve((t) => cubic(a, b, c, e, t))
        ctrl = c
        cur = e
      } else if (C === 'Q' || C === 'T') {
        const a = cur
        const b = C === 'Q' ? to(rel) : mirror()
        const e = to(rel)
        curve((t) => quad(a, b, e, t))
        ctrl = b
        cur = e
      } else if (C === 'Z') {
        cur = start
        cmd = null
        ctrl = null
      } else if (C === 'A') fail('the path cannot use arcs (A): draw round parts with C or Q')
      else fail('the path has a command "' + cmd + '" that paths do not have')
    }
    return pts.map((p) => [p[0], -p[1]])
  }

  /**
   * Any closed outline as n evenly spaced points (256 if left out), centred on the origin, with
   * y going up: from a list of points [x, y], or an SVG path such as "M 0 0 L 40 0 L 20 30 Z".
   */
  show.outline = (given, n) => {
    const fail = (problem) => S.fail('show.outline', problem)
    const count = n === undefined ? 256 : n
    if (!Number.isInteger(count) || count < 8 || count > 1024)
      fail('n is a whole number of points from 8 to 1024')
    let pts
    if (typeof given === 'string') pts = fromPath(given)
    else if (Array.isArray(given) && given.every(S.point)) pts = given
    else fail('takes a list of points [x, y], or an SVG path such as "M 0 0 L 40 0 L 20 30 Z"')
    const unique = pts.filter(
      (p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-9
    )
    if (unique.length < 3) fail('an outline needs at least three different points')
    const even = window.motion.resample(unique, count, true)
    if (!(window.motion.length(even, true) > 0)) fail('the outline has no size')
    const cx = even.reduce((a, p) => a + p[0], 0) / count
    const cy = even.reduce((a, p) => a + p[1], 0) / count
    return even.map((p) => [p[0] - cx, p[1] - cy])
  }

  /** Points along one turn of the tip, for the line it draws. */
  const TRAIL = 900
  const traces = new WeakMap()
  const traceOf = (terms) => {
    let line = traces.get(terms)
    if (!line) {
      line = Array.from({ length: TRAIL + 1 }, (_, i) =>
        window.plot.epicycles(terms, i / TRAIL).at(-1)
      )
      traces.set(terms, line)
    }
    return line
  }

  /**
   * A chain of turning circles (from plot.fourier) at t, from 0 to 1 for one turn: each of the
   * large ones a colour of its own, the small ones fading, and the line the tip has drawn so far,
   * glowing at its newest end (line: false leaves it out). Gives the tip.
   */
  B.circles = function (terms, t, o) {
    const opt = o || {}
    if (!Array.isArray(terms) || !terms.every((c) => c && S.finite(c.r) && S.finite(c.freq)))
      S.fail('pen.circles', 'needs circles from plot.fourier and t from 0 to 1')
    const chain = window.plot.epicycles(terms, t)
    const tip = chain[chain.length - 1]
    const ctx = this.ctx
    if (!ctx) return tip
    const k = this.k
    const px = chain.map((q) => this.at(q))
    const show = Math.min(terms.length, opt.show === undefined ? 60 : opt.show)
    ctx.save()
    for (let j = 0; j < show; j++) {
      const r = terms[j].r * this.scale
      if (r < 0.6) continue
      const f = Math.min(1, j / 24)
      const hue = (opt.hue === undefined ? 0.52 : opt.hue) + j * 0.083
      ctx.strokeStyle = S.wheel(hue, this.dark, 0.55 - 0.38 * f)
      ctx.lineWidth = (1.3 - 0.6 * f) * k
      ctx.beginPath()
      ctx.arc(px[j][0], px[j][1], r, 0, TAU)
      ctx.stroke()
      ctx.strokeStyle = S.wheel(hue, this.dark, 0.95 - 0.45 * f)
      ctx.lineWidth = (1.8 - 0.9 * f) * k
      ctx.beginPath()
      ctx.moveTo(px[j][0], px[j][1])
      ctx.lineTo(px[j + 1][0], px[j + 1][1])
      ctx.stroke()
    }
    ctx.restore()
    if (opt.line !== false) {
      const line = traceOf(terms).slice(0, Math.floor(Math.max(0, Math.min(1, t)) * TRAIL) + 1)
      line.push(tip)
      if (t >= 0.999 && line.length > 3)
        this.line(line, { width: 0, fill: S.wheel(0.1, this.dark, 0.1) })
      this.trail(line, {
        fade: false,
        color: opt.color === undefined ? 0.1 : opt.color,
        width: 1.9
      })
    }
    this.dot(tip, {
      r: 3.4,
      color: this.dark ? '#fff8e8' : S.wheel(0.08, false),
      glow: this.reduced ? 0 : 18
    })
    return tip
  }
})()
