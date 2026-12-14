/*
 * ui.nodes: boxes joined by lines, for lists, trees, graphs, states and flows. LC.placeNodes
 * decides where the boxes go; the rest draws them as one picture that scales with the page.
 */
;(() => {
  'use strict'
  const LC = window.LC
  const FONT = 15
  const LINE = 19
  const CHAR = 8.4 // a little wider than the widest common letters at this size
  const LINK_CHAR = 7.6 // the same for the smaller labels on the lines
  const GAP_X = 34
  const GAP_Y = 46
  const EDGE = 4
  const LAYOUTS = ['row', 'tree', 'layers', 'across', 'free']

  /** Splits a label into lines of about 18 characters, never inside a word. */
  const wrap = (text) => {
    const lines = []
    for (const word of String(text).split(/\s+/).filter(Boolean)) {
      const last = lines[lines.length - 1]
      if (last !== undefined && (last + ' ' + word).length <= 18)
        lines[lines.length - 1] += ' ' + word
      else lines.push(word)
    }
    return lines.length ? lines : ['']
  }
  /** About how wide a label on a line comes out. */
  const labelWidth = (label) => String(label).length * LINK_CHAR
  const linesOf = (n) => [
    ...wrap(n.label === undefined ? n.id : n.label),
    ...(n.note === undefined || n.note === '' ? [] : [String(n.note)])
  ]

  LC.placeNodes = (nodes, links, layout) => {
    const size = {}
    for (const n of nodes) {
      const lines = linesOf(n)
      size[n.id] = {
        w: Math.max(40, Math.max(...lines.map((l) => l.length)) * CHAR + 22),
        h: lines.length * LINE + 17
      }
    }
    const known = links.filter((l) => size[l.from] && size[l.to] && l.from !== l.to)
    const boxes = {}
    const put = (id, cx, cy) =>
      (boxes[id] = { x: cx - size[id].w / 2, y: cy - size[id].h / 2, ...size[id] })

    if (layout === 'free') {
      nodes.forEach((n, i) => {
        const [x, y] = n.at || [(i + 0.5) / nodes.length, 0.5]
        put(n.id, x * 560, y * 320)
      })
    } else if (layout === 'row') {
      let x = 0
      nodes.forEach((n, i) => {
        // A label on a line to the next box needs room between them.
        const labels = known
          .filter((l) => i > 0 && l.label && [l.from, l.to].includes(n.id))
          .filter((l) => [l.from, l.to].includes(nodes[i - 1].id))
          .map((l) => labelWidth(l.label) + 34)
        if (i) x += Math.max(GAP_X, ...labels)
        put(n.id, x + size[n.id].w / 2, 0)
        x += size[n.id].w
      })
    } else {
      const tree = layout === 'tree' && treeOf(nodes, known)
      if (tree) placeTree(tree, size, put)
      else placeLayers(nodes, known, size, put, layout === 'across')
    }

    // Shift everything so it starts at the edge.
    const all = Object.values(boxes)
    if (!all.length) return { width: 0, height: 0, boxes }
    // Lines that jump over boxes in a row go above them.
    const over = layout === 'row' && known.some((l) => far(nodes, l))
    const left = Math.min(...all.map((b) => b.x)) - EDGE
    const top = Math.min(...all.map((b) => b.y)) - EDGE - (over ? 44 : 0)
    for (const b of all) {
      b.x -= left
      b.y -= top
    }
    return {
      width: Math.max(...all.map((b) => b.x + b.w)) + EDGE,
      height: Math.max(...all.map((b) => b.y + b.h)) + EDGE,
      boxes
    }
  }

  const far = (nodes, l) => {
    const at = (id) => nodes.findIndex((n) => n.id === id)
    return Math.abs(at(l.from) - at(l.to)) > 1
  }

  /** The links as a tree (or several), or null when a node has two parents or there is a loop. */
  const treeOf = (nodes, links) => {
    const children = {}
    const parent = {}
    for (const n of nodes) children[n.id] = []
    for (const l of links) {
      if (parent[l.to] !== undefined) return null
      parent[l.to] = l.from
      children[l.from].push(l.to)
    }
    const roots = nodes.filter((n) => parent[n.id] === undefined).map((n) => n.id)
    let seen = 0
    const count = (id) => {
      seen++
      children[id].forEach(count)
    }
    roots.forEach(count)
    return seen === nodes.length ? { roots, children } : null
  }

  const placeTree = ({ roots, children }, size, put) => {
    const heights = []
    const measure = (id, d) => {
      heights[d] = Math.max(heights[d] || 0, size[id].h)
      children[id].forEach((c) => measure(c, d + 1))
    }
    roots.forEach((r) => measure(r, 0))
    const middle = heights.map(
      (h, d) => heights.slice(0, d).reduce((y, x) => y + x + GAP_Y, 0) + h / 2
    )
    const span = {}
    const spread = (id) => {
      const below = children[id].reduce((w, c, i) => w + spread(c) + (i ? GAP_X : 0), 0)
      return (span[id] = Math.max(size[id].w, below))
    }
    const place = (id, x, d) => {
      const kids = children[id]
      const below = kids.reduce((w, c, i) => w + span[c] + (i ? GAP_X : 0), 0)
      let at = x + (span[id] - below) / 2
      const mids = kids.map((c) => {
        const mid = place(c, at, d + 1)
        at += span[c] + GAP_X
        return mid
      })
      const mid = mids.length ? (mids[0] + mids[mids.length - 1]) / 2 : x + span[id] / 2
      put(id, mid, middle[d])
      return mid
    }
    let x = 0
    for (const r of roots) {
      spread(r)
      place(r, x, 0)
      x += span[r] + GAP_X
    }
  }

  /** Each node one layer after the last thing that leads to it; a loop is cut where it closes. */
  const placeLayers = (nodes, links, size, put, across) => {
    const depth = {}
    const visit = (id, path) => {
      if (depth[id] !== undefined) return depth[id]
      if (path.includes(id)) return -1
      const before = links.filter((l) => l.to === id).map((l) => visit(l.from, [...path, id]))
      const d = Math.max(-1, ...before) + 1
      if (!path.length) depth[id] = d
      return d
    }
    for (const n of nodes) visit(n.id, [])
    const layers = []
    for (const n of nodes) (layers[depth[n.id]] = layers[depth[n.id]] || []).push(n.id)
    const used = layers.filter(Boolean)
    const along = across ? 'h' : 'w'
    const deep = across ? 'w' : 'h'
    const gap = across ? 18 : GAP_X
    const total = (ids) => ids.reduce((t, id, i) => t + size[id][along] + (i ? gap : 0), 0)
    const widest = Math.max(0, ...used.map(total))
    let y = 0
    for (const ids of used) {
      const thick = Math.max(...ids.map((id) => size[id][deep]))
      let x = (widest - total(ids)) / 2
      for (const id of ids) {
        const a = x + size[id][along] / 2
        const b = across ? y + size[id].w / 2 : y + thick / 2
        if (across) put(id, b, a)
        else put(id, a, b)
        x += size[id][along] + gap
      }
      y += thick + (across ? 90 : GAP_Y)
    }
  }

  // ---------- Drawing ----------

  const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2]
  /** Where the line from a box's middle towards a point leaves the box. */
  const leave = (b, [tx, ty]) => {
    const [cx, cy] = centre(b)
    const dx = tx - cx
    const dy = ty - cy
    const k = Math.min(
      dx ? (b.w / 2 + 3) / Math.abs(dx) : Infinity,
      dy ? (b.h / 2 + 3) / Math.abs(dy) : Infinity
    )
    return Number.isFinite(k) ? [cx + dx * Math.min(k, 1), cy + dy * Math.min(k, 1)] : [cx, cy]
  }

  /** The line of a link, where its label sits, and the space the two need. */
  const route = (l, boxes, how) => {
    const a = boxes[l.from]
    const b = boxes[l.to]
    let d
    let label
    let reach
    if (l.from === l.to) {
      const [x, y] = [a.x + a.w, a.y + a.h / 2]
      d = 'M' + (x + 3) + ' ' + (y - 8) + ' c26 -14 26 30 0 16'
      // Beside the loop, so the two don't cover each other.
      label = [x + 26 + labelWidth(l.label || '') / 2, y]
      reach = [x, y - 18, x + 26, y + 14]
    } else {
      const [p, q] = [centre(a), centre(b)]
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      let bend = [mid[0], mid[1]]
      if (how === 'over') bend = [mid[0], Math.min(a.y, b.y) - 44]
      else if (how === 'apart') {
        // Two links between the same boxes each take their own side.
        const long = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
        bend = [mid[0] - ((q[1] - p[1]) / long) * 30, mid[1] + ((q[0] - p[0]) / long) * 30]
      }
      const from = leave(a, bend)
      const to = leave(b, bend)
      d = 'M' + from.join(' ') + ' Q' + bend.join(' ') + ' ' + to.join(' ')
      const at = (t, i) => (1 - t) ** 2 * from[i] + 2 * t * (1 - t) * bend[i] + t * t * to[i]
      label = [at(0.5, 0), at(0.5, 1)]
      const along = [0, 0.25, 0.5, 0.75, 1]
      const [xs, ys] = [0, 1].map((i) => along.map((t) => at(t, i)))
      reach = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }
    if (l.label !== undefined && l.label !== '') {
      const half = labelWidth(l.label) / 2
      reach = [
        Math.min(reach[0], label[0] - half),
        Math.min(reach[1], label[1] - 12),
        Math.max(reach[2], label[0] + half),
        Math.max(reach[3], label[1] + 10)
      ]
    }
    return { d, label, reach }
  }

  const drawLink = (l, { d, label }) => {
    const g = LC.svg('g', { class: 'lc-link' + (l.on ? ' lc-link-on' : '') })
    const path = LC.svg('path', { d, fill: 'none', 'stroke-width': l.on ? 3 : 1.5 })
    if (l.arrow !== false)
      path.setAttribute('marker-end', 'url(#' + (l.on ? 'lc-tip-on' : 'lc-tip') + ')')
    g.append(path)
    if (l.label !== undefined && l.label !== '') {
      const t = LC.svg('text', {
        x: label[0],
        y: label[1] + 4,
        'text-anchor': 'middle',
        'font-size': 13.5
      })
      t.textContent = String(l.label)
      g.append(t)
    }
    return g
  }

  const drawNode = (n, b) => {
    const g = LC.svg('g', {
      class: 'lc-node' + (n.on ? ' lc-node-on' : '') + (n.faint ? ' lc-node-faint' : ''),
      'data-node': n.id
    })
    const rect = LC.svg('rect', {
      x: b.x,
      y: b.y,
      width: b.w,
      height: b.h,
      rx: 7,
      'stroke-width': n.on ? 3 : 1.25
    })
    if (n.faint) rect.setAttribute('stroke-dasharray', '4 4')
    const text = LC.svg('text', { 'text-anchor': 'middle', 'font-size': FONT })
    const lines = linesOf(n)
    const labelLines = lines.length - (n.note === undefined || n.note === '' ? 0 : 1)
    lines.forEach((line, i) => {
      const t = LC.svg('tspan', { x: b.x + b.w / 2, y: b.y + 8 + LINE * (i + 0.74) })
      if (i >= labelLines) t.setAttribute('class', 'lc-note')
      t.textContent = line
      text.append(t)
    })
    g.append(rect, text)
    return g
  }

  const tip = (id) => {
    const m = LC.svg('marker', {
      id,
      viewBox: '0 0 10 10',
      refX: 8,
      refY: 5,
      markerWidth: 9,
      markerHeight: 9,
      markerUnits: 'userSpaceOnUse',
      orient: 'auto'
    })
    m.append(LC.svg('path', { d: 'M0 0 L10 5 L0 10 z' }))
    return m
  }

  LC.parts.nodes = (host) => {
    host.classList.add('lc-nodes')
    const svg = LC.svg('svg', { role: 'img' })
    host.append(svg)
    return {
      update: (d) => {
        const layout = d.layout || 'layers'
        if (!LAYOUTS.includes(layout))
          throw new Error('ui.nodes has no layout "' + layout + '"; use ' + LAYOUTS.join(', '))
        const nodes = d.nodes || []
        const name = new Map(nodes.map((n) => [n.id, n.label === undefined ? n.id : n.label]))
        const links = (d.links || []).filter((l) => name.has(l.from) && name.has(l.to))
        const p = LC.placeNodes(nodes, links, layout)
        const how = (l) => {
          if (layout === 'row' && far(nodes, l)) return 'over'
          return links.some((m) => m.from === l.to && m.to === l.from) ? 'apart' : ''
        }
        const routes = links.map((l) => route(l, p.boxes, how(l)))
        // Lines and their labels may stick out past the boxes, so the picture grows to hold them.
        const x = Math.floor(Math.min(0, ...routes.map((r) => r.reach[0] - EDGE)))
        const y = Math.floor(Math.min(0, ...routes.map((r) => r.reach[1] - EDGE)))
        const right = Math.ceil(Math.max(p.width, 1, ...routes.map((r) => r.reach[2] + EDGE)))
        const bottom = Math.ceil(Math.max(p.height, 1, ...routes.map((r) => r.reach[3] + EDGE)))
        const width = right - x
        svg.setAttribute('viewBox', [x, y, width, bottom - y].join(' '))
        // It shrinks to fit, but never so far that a label is under 13 pixels: then it scrolls.
        svg.style.width = width + 'px'
        svg.style.minWidth = Math.ceil((width * 13) / FONT) + 'px'
        const defs = LC.svg('defs', {})
        defs.append(tip('lc-tip'), tip('lc-tip-on'))
        svg.replaceChildren(
          defs,
          ...links.map((l, i) => drawLink(l, routes[i])),
          ...nodes.map((n) => drawNode(n, p.boxes[n.id]))
        )
        const linked = new Set(links.flatMap((l) => [l.from, l.to]))
        svg.setAttribute(
          'aria-label',
          [
            ...links.map(
              (l) =>
                name.get(l.from) +
                (l.arrow === false ? ' – ' : ' → ') +
                name.get(l.to) +
                (l.label ? ' (' + l.label + ')' : '')
            ),
            ...nodes.filter((n) => !linked.has(n.id)).map((n) => String(name.get(n.id)))
          ].join(', ')
        )
      }
    }
  }
})()
