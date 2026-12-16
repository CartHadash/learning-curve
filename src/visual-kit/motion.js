/*
 * Motion: small tools for smooth pictures (visual run 1, 2026-12-15). A page reaches them as
 * `motion`. Everything here is plain arithmetic on numbers and points, so a frame can be worked
 * out for any moment: a watch draws scene progress `t` from 0 to 1, and a hands-on visual can
 * glide from one setting to the next with motion.play.
 *
 * Points are [x, y] pairs. Reduce Motion is honoured in play (it jumps to the end) and by the
 * frame, which shows each scene of a watch at its end with a calm fade.
 */
;(() => {
  'use strict'
  const LC = window.LC

  /** 0 below 0, 1 above 1; a missing number counts as the start. */
  const clamp = (t) => (t > 0 ? (t < 1 ? t : 1) : 0)

  /** Each takes progress from 0 to 1 and gives it back reshaped. No bounce: a picture settles. */
  const ease = {
    linear: (t) => t,
    // Gathers speed: for something that leaves.
    in: (t) => t * t * t,
    // Starts at once and settles: for something that arrives.
    out: (t) => 1 - Math.pow(1 - t, 4),
    // Gathers speed and settles: for something that moves across the picture.
    inOut: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(2 - 2 * t, 4) / 2)
  }
  const easing = (e) => {
    if (typeof e === 'function') return e
    const name = e === undefined ? 'inOut' : e
    if (!Object.prototype.hasOwnProperty.call(ease, name))
      throw new Error(
        'There is no easing called "' + name + '": use ' + Object.keys(ease).join(', ')
      )
    return ease[name]
  }

  /**
   * How far a part of a scene has got: 0 until `from`, 1 after `to`, eased in between. This is
   * how one scene runs several moves in turn: span(t, 0, 0.5) then span(t, 0.4, 1).
   */
  const span = (t, from, to, e) => {
    if (!(to > from)) return t >= to ? 1 : 0
    return easing(e)(clamp((t - from) / (to - from)))
  }

  /** The way from a to b at t: numbers, lists and objects of numbers alike. */
  const mix = (a, b, t) => {
    if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length)
        throw new Error(
          'mix needs two lists of the same length, not ' + a.length + ' and ' + b.length
        )
      return a.map((v, i) => mix(v, b[i], t))
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const out = {}
      for (const k in a) out[k] = k in b ? mix(a[k], b[k], t) : a[k]
      return out
    }
    // Words, switches and the like can't be halfway: they change at the middle.
    return t < 0.5 ? a : b
  }

  // ---------- Lines through points ----------

  const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1])
  const ring = (points, closed) => (closed && points.length > 1 ? [...points, points[0]] : points)

  /** The length of the line through the points. */
  const length = (points, closed) => {
    const all = ring(points, closed)
    let sum = 0
    for (let i = 1; i < all.length; i++) sum += dist(all[i - 1], all[i])
    return sum
  }

  /** The point a fraction f of the way along the line. */
  const along = (all, total, f) => {
    let left = clamp(f) * total
    for (let i = 1; i < all.length; i++) {
      const d = dist(all[i - 1], all[i])
      if (left <= d || i === all.length - 1) return mix(all[i - 1], all[i], d ? clamp(left / d) : 0)
      left -= d
    }
    return all[0].slice()
  }

  /** n points spread evenly along the line, so two lines can be matched point for point. */
  const resample = (points, n, closed) => {
    if (!points.length) return []
    const all = ring(points, closed)
    const total = length(all)
    const count = Math.max(2, Math.round(n))
    // A closed line's last point would sit on its first.
    const parts = closed ? count : count - 1
    return Array.from({ length: count }, (_, i) => along(all, total, i / parts))
  }

  /**
   * The first fraction t of the line, as points, its tip exactly at t: for a curve that draws
   * itself, a path followed, a vector growing out of its tail.
   */
  const trace = (points, t, closed) => {
    const all = ring(points, closed)
    if (all.length < 2) return all.slice()
    const want = clamp(t) * length(all)
    if (want <= 0) return [all[0].slice()]
    const out = [all[0]]
    let gone = 0
    for (let i = 1; i < all.length; i++) {
      const d = dist(all[i - 1], all[i])
      if (gone + d >= want) {
        out.push(mix(all[i - 1], all[i], d ? (want - gone) / d : 0))
        return out
      }
      out.push(all[i])
      gone += d
    }
    return out
  }

  /**
   * One shape becoming another: both are spread over the same number of points, matched so a
   * closed shape doesn't twist on its way, then mixed at t.
   */
  const morph = (from, to, t, closed) => {
    const n = Math.max(from.length, to.length, closed ? 72 : 48)
    const a = resample(from, n, closed)
    let b = resample(to, n, closed)
    if (closed) {
      // Start the second shape at the point that keeps every point's journey shortest.
      let best = 0
      let least = Infinity
      for (let s = 0; s < n; s++) {
        let sum = 0
        for (let i = 0; i < n && sum < least; i++) {
          const q = b[(i + s) % n]
          sum += (q[0] - a[i][0]) ** 2 + (q[1] - a[i][1]) ** 2
        }
        if (sum < least) [least, best] = [sum, s]
      }
      b = b.map((_, i) => b[(i + best) % n])
    }
    return mix(a, b, t)
  }

  /** Points of y = f(x) from a to b, leaving out where f has no value. */
  const sample = (f, a, b, n) => {
    const count = Math.max(2, Math.round(n === undefined ? 96 : n))
    const out = []
    for (let i = 0; i < count; i++) {
      const x = a + ((b - a) * i) / (count - 1)
      const y = f(x)
      if (Number.isFinite(y)) out.push([x, y])
    }
    return out
  }

  const num = (v) => String(Math.round(v * 100) / 100)
  const pt = (p) => num(p[0]) + ' ' + num(p[1])

  /** An SVG path through the points, with straight pieces. */
  const path = (points, closed) =>
    points.length ? 'M' + points.map(pt).join(' L') + (closed ? ' Z' : '') : ''

  /** An SVG path through the points along a smooth curve that passes through each of them. */
  const smooth = (points, closed) => {
    const n = points.length
    if (n < 3) return path(points, closed)
    const at = (i) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))])
    let d = 'M' + pt(points[0])
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
      // Each piece leaves a point heading the way its neighbours lie, so the curve has no kinks.
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
      d += ' C' + pt(c1) + ' ' + pt(c2) + ' ' + pt(p2)
    }
    return d + (closed ? ' Z' : '')
  }

  // ---------- Moving between two settings ----------

  /** Whether the learner asked for less motion (Settings on the Mac, Accessibility). */
  const reduced = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const running = new Map()
  /**
   * Calls draw(t) on every frame for ms milliseconds, t going from 0 to 1 along the easing. A new
   * play under the same name stops the old one, so a slider moved quickly never leaves two
   * pictures fighting. With Reduce Motion it draws the end at once.
   */
  const play = (name, ms, draw, e) => {
    const old = running.get(name)
    if (old) old.stop()
    const shape = easing(e === undefined ? 'out' : e)
    let frame = null
    const me = {
      stop: () => {
        if (frame !== null) window.cancelAnimationFrame(frame)
        frame = null
        if (running.get(name) === me) running.delete(name)
      }
    }
    if (reduced() || !(ms > 0) || typeof window.requestAnimationFrame !== 'function') {
      draw(1)
      return me
    }
    running.set(name, me)
    let first = null
    const tick = (now) => {
      if (first === null) first = now
      const t = clamp((now - first) / ms)
      try {
        draw(shape(t))
      } catch (err) {
        me.stop()
        throw err
      }
      if (t < 1 && running.get(name) === me) frame = window.requestAnimationFrame(tick)
      else me.stop()
    }
    frame = window.requestAnimationFrame(tick)
    return me
  }
  /** Stops every play, as Reset does. */
  const stopAll = () => [...running.values()].forEach((m) => m.stop())

  LC.motion = {
    ease,
    span,
    mix,
    length,
    resample,
    trace,
    morph,
    sample,
    path,
    smooth,
    play,
    stopAll,
    get reduced() {
      return reduced()
    }
  }
  window.motion = LC.motion
})()
