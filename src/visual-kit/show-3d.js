/*
 * A simple view into space on a canvas (see show.js): points [x, y, z] with z going up, turned and
 * tilted towards the learner, a little perspective, and depth shading so what is far is fainter
 * and smaller. Lines, dots, axes and a surface z = f(x, y), drawn back to front.
 */
;(() => {
  'use strict'
  const LC = window.LC
  const S = LC.canvas
  const B = S.blocks
  const point3 = (p) => Array.isArray(p) && p.length === 3 && p.every(S.finite)

  /**
   * A view: `turn` round the upright axis and `tilt` (looking down) in radians, `size` the radius
   * of what is shown in the picture's units (the depth shading spans it), `at` where the origin
   * goes in the picture.
   */
  const view = (pen, o) => {
    const opt = o || {}
    const turn = opt.turn === undefined ? 0.6 : opt.turn
    const tilt = opt.tilt === undefined ? 0.45 : opt.tilt
    const size = opt.size || Math.min(pen.x[1] - pen.x[0], pen.y[1] - pen.y[0]) / 2
    const at = opt.at || [(pen.x[0] + pen.x[1]) / 2, (pen.y[0] + pen.y[1]) / 2]
    const [ct, st] = [Math.cos(turn), Math.sin(turn)]
    const [cl, sl] = [Math.cos(tilt), Math.sin(tilt)]
    const far = size * 5
    /** [x, y] in the picture, and depth from 0 (nearest) to 1 (furthest). */
    const project = (p) => {
      if (!point3(p)) S.fail('view', 'points in space are [x, y, z]')
      const x1 = p[0] * ct - p[1] * st
      const y1 = p[0] * st + p[1] * ct
      const depth = y1 * cl - p[2] * sl
      const up = p[2] * cl + y1 * sl
      const f = far / (far + depth)
      return [at[0] + x1 * f, at[1] + up * f, Math.max(0, Math.min(1, 0.5 + depth / (2 * size)))]
    }
    const fade = (d) => 1 - 0.55 * d
    const v = {
      project,
      /** A line through points in space, fainter the further away it is. */
      line: (points, lo) => {
        const opt2 = lo || {}
        const pts = points.map(project)
        const d = pts.reduce((a, q) => a + q[2], 0) / pts.length
        pen.line(pts, { ...opt2, alpha: (opt2.alpha === undefined ? 1 : opt2.alpha) * fade(d) })
        return v
      },
      arrow: (from, to, lo) => {
        const opt2 = lo || {}
        const [a, b] = [project(from), project(to)]
        pen.arrow(a, b, {
          ...opt2,
          alpha: (opt2.alpha === undefined ? 1 : opt2.alpha) * fade(b[2])
        })
        return v
      },
      /** Dots in space, the far ones drawn first, smaller and fainter. */
      dots: (points, lo) => {
        const opt2 = lo || {}
        const r = opt2.r === undefined ? 3 : opt2.r
        points
          .map((p, i) => [project(p), i])
          .sort((a, b) => b[0][2] - a[0][2])
          .forEach(([q, i]) =>
            pen.dot(q, {
              ...opt2,
              color: typeof opt2.color === 'function' ? opt2.color(points[i], i) : opt2.color,
              r: r * (1.15 - 0.4 * q[2]),
              alpha: (opt2.alpha === undefined ? 1 : opt2.alpha) * fade(q[2])
            })
          )
        return v
      },
      text: (words, p, lo) => {
        pen.text(words, project(p), lo)
        return v
      },
      /** Three axes from the origin, each `length` long, named. */
      axes: (length, names) => {
        const n = names || ['x', 'y', 'z']
        const L = length || size * 0.8
        ;[
          [L, 0, 0],
          [0, L, 0],
          [0, 0, L]
        ].forEach((tip, i) => {
          v.arrow([0, 0, 0], tip, { color: 'muted', width: 1.4, head: 7 })
          v.text(
            n[i],
            tip.map((c) => c * 1.12),
            { color: 'muted', size: 12 }
          )
        })
        return v
      },
      /**
       * The surface z = f(x, y) over the ranges x and y, as n by n tiles coloured low to high on
       * the strip the key shows, lit by how much each faces the learner, drawn back to front.
       */
      surface: (f, lo) => {
        const opt2 = lo || {}
        if (typeof f !== 'function') S.fail('view.surface', 'needs a function (x, y) => z')
        const X = opt2.x || [-size, size]
        const Y = opt2.y || [-size, size]
        const n = Math.max(4, Math.min(60, opt2.n || 28))
        const P = []
        let zlo = Infinity
        let zhi = -Infinity
        for (let i = 0; i <= n; i++) {
          P.push([])
          for (let j = 0; j <= n; j++) {
            const x = X[0] + (i / n) * (X[1] - X[0])
            const y = Y[0] + (j / n) * (Y[1] - Y[0])
            const z = f(x, y)
            P[i].push([x, y, isFinite(z) ? z : 0])
            if (isFinite(z)) {
              zlo = Math.min(zlo, z)
              zhi = Math.max(zhi, z)
            }
          }
        }
        const lo0 = opt2.from === undefined ? zlo : opt2.from
        const spread = (opt2.to === undefined ? zhi : opt2.to) - lo0 || 1
        const tiles = []
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            const c = [P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1]]
            const q = c.map(project)
            // Facing: the turn of the tile on screen against its size, so edge-on tiles go dark.
            const area =
              Math.abs(
                (q[2][0] - q[0][0]) * (q[3][1] - q[1][1]) -
                  (q[3][0] - q[1][0]) * (q[2][1] - q[0][1])
              ) / 2
            const flat = ((X[1] - X[0]) / n) * ((Y[1] - Y[0]) / n) || 1
            const lit = Math.max(0.35, Math.min(1, 0.35 + area / flat))
            const z = c.reduce((a, p) => a + p[2], 0) / 4
            tiles.push({ q, d: q.reduce((a, p) => a + p[2], 0) / 4, lit, h: (z - lo0) / spread })
          }
        tiles.sort((a, b) => b.d - a.d)
        const ctx = pen.ctx
        if (!ctx) return v
        ctx.save()
        for (const t of tiles) {
          const [r, g, b] = S.heatRgb(t.h, pen.dark)
          const k = t.lit * (1 - 0.3 * t.d)
          ctx.fillStyle = 'rgb(' + ((r * k) | 0) + ',' + ((g * k) | 0) + ',' + ((b * k) | 0) + ')'
          ctx.strokeStyle = pen.dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.12)'
          ctx.lineWidth = 0.6 * pen.k
          ctx.beginPath()
          t.q.forEach((p, i) => {
            const [x, y] = pen.at(p)
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
          })
          ctx.closePath()
          ctx.fill()
          if (opt2.mesh !== false) ctx.stroke()
        }
        ctx.restore()
        return v
      }
    }
    return v
  }
  B.view = function (o) {
    return view(this, o)
  }
})()
