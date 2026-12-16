/** Pages for `npm run check:visuals`: good ones that must pass, bad ones that must be caught. */
export interface Fixture {
  name: string
  js: string
  facts: number
  /** What the check must say; absent when the page is good. */
  problem?: RegExp
}

const fine = "tests: [{ fact: 'f', run: () => true }]"

export const GOOD: Fixture[] = [
  {
    name: 'grid',
    facts: 1,
    js: `visual({
      params: { r: { type: 'slider', label: 'Row', min: 0, max: 3, value: 1 } },
      compute: (p) => ({ a: [0, 1, 2, 3].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)), row: p.r }),
      draw: (ui, s) => {
        ui.grid('a', { values: s.a, on: s.a[0].map((_, c) => [s.row, c]), caption: 'The array \`a\`' })
        if (!ui.asking) ui.grid('row', { values: [s.a[s.row]], rows: [], caption: '\`a[' + s.row + ']\`' })
      },
      readout: () => [['shape', '(5,)']],
      ask: [{ question: (s) => 'Which cells does \`a[' + s.row + ']\` pick?', pick: { grid: 'a' },
        answer: (s) => s.a[0].map((_, c) => [s.row, c]), why: 'One index picks a whole row.' }],
      tests: [{ fact: 'a[1] is [5, 6, 7, 8, 9]', run: (c) => { const s = c({ r: 1 }); return s.a[s.row].join() === '5,6,7,8,9' } }]
    })`
  },
  {
    name: 'code',
    facts: 1,
    js: `
const lines = ['def fact(n):', '    if n == 0:', '        return 1', '    return n * fact(n - 1)']
const trace = (n) => {
  const out = []
  const stack = []
  const go = (k) => {
    stack.push('fact(' + k + ')')
    out.push({ line: k ? 4 : 3, n: k, stack: [...stack], say: k ? '\`fact(' + k + ')\` needs \`fact(' + (k - 1) + ')\` first.' : '\`fact(0)\` returns 1.' })
    const v = k ? k * go(k - 1) : 1
    stack.pop()
    out.push({ line: k ? 4 : 3, n: k, stack: [...stack], value: v, say: '\`fact(' + k + ')\` gives ' + v + '.' })
    return v
  }
  go(n)
  return out
}
visual({
  layout: 'side',
  params: { n: { type: 'slider', label: '\`n\`', min: 0, max: 4, value: 3 } },
  steps: (p) => trace(p.n),
  compute: (p, i) => trace(p.n)[i],
  draw: (ui, s) => {
    ui.code('code', { lines, current: s.line, vars: [['n', s.n]], output: s.value === undefined ? [] : [s.value] })
    ui.grid('stack', { values: s.stack.length ? [...s.stack].reverse().map((f) => [f]) : [['empty']], rows: [], cols: [], on: [[0, 0]], caption: 'Call stack, newest on top' })
  },
  tests: [{ fact: 'fact(3) is 6', run: () => trace(3).at(-1).value === 6 }]
})`
  },
  {
    name: 'nodes',
    facts: 1,
    js: `
const order = ['8', '3', '1', '6', '10', '14']
visual({
  steps: order.map((n) => ({ say: 'Visit ' + n + '.' })),
  compute: (p, i) => ({ seen: order.slice(0, i + 1) }),
  draw: (ui, s) => {
    ui.nodes('tree', {
      layout: 'tree',
      nodes: ['8', '3', '10', '1', '6', '14'].map((id) => ({ id, label: id, on: s.seen.at(-1) === id, faint: !s.seen.includes(id) })),
      links: [['8', '3'], ['8', '10'], ['3', '1'], ['3', '6'], ['10', '14']].map(([from, to]) => ({ from, to }))
    })
    ui.nodes('names', { layout: 'across',
      nodes: [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }, { id: 'v', label: '[1, 2, 3]', on: true, note: 'one list' }],
      links: [{ from: 'a', to: 'v', on: true }, { from: 'b', to: 'v', label: 'same list' }] })
    ui.nodes('row', { layout: 'row',
      nodes: ['head', 'A', 'B', 'None'].map((id) => ({ id, label: id, on: id === 'A' })),
      links: [{ from: 'head', to: 'A' }, { from: 'A', to: 'B', label: 'next' }, { from: 'B', to: 'None' }, { from: 'A', to: 'None', label: 'skip', on: true }] })
  },
  tests: [{ fact: 'the first node visited is the root', run: (c) => c({}, 0).seen[0] === '8' }]
})`
  },
  {
    name: 'own-svg',
    facts: 1,
    js: `visual({
      params: {
        shift: { type: 'slider', label: 'Demand', min: -20, max: 20, step: 5, value: 0 },
        grid: { type: 'switch', label: 'Show guides', value: true },
        side: { type: 'choice', label: 'Show', options: ['both', 'demand', 'supply'], value: 'both' }
      },
      compute: (p) => ({ price: (60 + p.shift) / 2, p }),
      draw: (ui, s) => ui.box('plot', (el, s) => {
        const y = (v) => 200 - v * 3
        el.innerHTML = '<svg viewBox="0 0 320 210" width="320" role="img" aria-label="Supply and demand">' +
          '<path d="M20 ' + y(60 + s.p.shift) + ' L280 ' + y(s.p.shift - 5) + '" stroke="var(--accent)" stroke-width="2" fill="none"/>' +
          '<circle cx="150" cy="' + y(s.price) + '" r="5" fill="var(--danger)"/></svg>'
      }),
      readout: (s) => [['price', s.price]],
      ask: [{ question: 'Demand rises by 20. What is the new price?', pick: { choice: ['30', '40', '50'] }, answer: () => 1 }],
      tests: [{ fact: 'a shift of 20 gives 40', run: (c) => c({ shift: 20 }).price === 40 }]
    })`
  },
  {
    name: 'labels on the lines',
    facts: 1,
    js: `visual({ compute: () => 1, draw: (ui) => {
      const link = (from, to, label) => ({ from, to, label })
      const states = [{ id: 'a', label: 'Ready' }, { id: 'b', label: 'Running' }]
      const lamp = [{ id: 'a', label: 'Off' }, { id: 'b', label: 'On' }]
      ui.nodes('states', { layout: 'row', nodes: states, links: [link('a', 'b', 'run'), link('b', 'a', 'pause')] })
      ui.nodes('lamp', { layout: 'layers', nodes: lamp, links: [link('a', 'b', 'press'), link('b', 'a', 'press')] })
      ui.nodes('self', { layout: 'row', nodes: lamp, links: [link('a', 'b', '1'), link('b', 'b', '0, 1')] })
      ui.nodes('vote', { layout: 'layers', nodes: lamp, links: [link('a', 'b', 'most members agree')] })
    }, ${fine} })`
  },
  {
    // Like the tutor's "Adding circles to build a square wave" (2026-12-15): turning circles in a
    // scene beside the graph they draw, with a dashed height carried across and a dragged point.
    name: 'square wave beside its circles',
    facts: 1,
    js: `
const odd = (k) => 2 * k + 1
const terms = (n) => Array.from({ length: n }, (_, k) => ({ freq: odd(k), r: 4 / (Math.PI * odd(k)) }))
const S = (n, t) => terms(n).reduce((s, c) => s + c.r * Math.sin(c.freq * t), 0)
const square = (t) => (Math.sin(t) >= 0 ? 1 : -1)
const chainAt = (n, t) => {
  const chain = [[0, 0]]
  let [x, y] = [0, 0]
  for (const c of terms(n)) {
    x += c.r * Math.cos(c.freq * t)
    y += c.r * Math.sin(c.freq * t)
    chain.push([x, y])
  }
  return chain
}

visual({
  layout: 'side',
  params: {
    n: { type: 'slider', label: 'Circles', min: 1, max: 8, step: 1, value: 1 },
    t: { type: 'slider', label: 'Time t', min: 0, max: 6.28, step: 0.01, value: 1 }
  },
  compute: (p) => {
    const chain = chainAt(p.n, p.t)
    return { n: p.n, t: p.t, chain, tip: chain[chain.length - 1] }
  },
  draw: (ui, s) => {
    const ts = terms(s.n)
    ui.scene('height', {
      x: [-1.5, 1.5],
      y: [-1.5, 1.5],
      alt: s.n + ' circles; the tip is at height ' + s.tip[1].toFixed(2),
      items: [
        ...ts.map((c, k) => ({ circle: s.chain[k], r: c.r, look: 'faint' })),
        { curve: s.chain, look: 'second' },
        { line: [s.tip, [1.5, s.tip[1]]], dash: true, look: 'faint' },
        { dot: s.tip, label: 'S_' + s.n + '(t)' }
      ]
    })
    ui.plane('graph', {
      x: [0, 6.3],
      y: [-1.5, 1.5],
      pi: true,
      labels: ['t', 'S_' + s.n + '(t)'],
      items: [
        { fn: square, look: 'faint', dash: true },
        { fn: (x) => S(s.n, x), look: 'second' },
        { fn: (x) => S(s.n, x), to: s.t },
        { dot: [s.t, S(s.n, s.t)], drag: ['t', null], label: 'S_' + s.n + '(t)' }
      ]
    })
  },
  readout: (s) => [['height', s.tip[1].toFixed(2)], ['circles', String(s.n)]],
  tests: [
    {
      fact: 'The tip height is the sum of the sines',
      run: (c) => {
        const s = c({ n: 5, t: 0.7 })
        return Math.abs(s.tip[1] - S(5, 0.7)) < 1e-9
      }
    }
  ]
})
`
  },
  {
    name: 'a surface in space, turning round and round',
    facts: 1,
    js: `
const f = (x, y) => Math.sin(x) * Math.cos(y)
visual({
  kind: 'watch',
  loop: true,
  steps: [{ say: 'The surface z = sin x cos y, seen from all round.', ms: 6000, hold: 0 }],
  compute: () => ({ top: f(Math.PI / 2, 0) }),
  draw: (ui, s, p, step, t) =>
    ui.canvas('space', {
      x: [-4.4, 4.4],
      y: [-3, 3],
      alt: 'The surface z = sin x cos y, turning.',
      draw: (pen) => {
        const v = pen.view({ turn: 0.6 + t * Math.PI * 2, tilt: 0.5, size: 4 })
        v.surface(f, { x: [-3, 3], y: [-3, 3] }).axes(3.6)
        v.dots([[Math.PI / 2, 0, 1]], { color: 0.08, r: 5 })
        pen.key({ title: 'height z', from: '−1', to: '1' })
      }
    }),
  tests: [{ fact: 'The top is at height 1', run: (c) => c({}).top === 1 }]
})
`
  },
  {
    name: 'a heat map with specks drifting on it',
    facts: 1,
    js: `
visual({
  params: { k: { type: 'slider', label: 'Spin', min: -2, max: 2, step: 0.5, value: 1 } },
  compute: (p) => ({ flow: (x, y) => [-p.k * y + 0.3 * x, p.k * x + 0.3 * y] }),
  draw: (ui, s) =>
    ui.canvas('heat', {
      x: [-3, 3],
      y: [-2, 2],
      alt: 'A spiral flow over a map of its speed.',
      draw: (pen) => {
        pen.heatmap((x, y) => Math.hypot(...s.flow(x, y)), { alpha: 0.35 })
        pen.swarm('specks', s.flow, { count: 1500 })
        pen.text('speed', [0, 1.7], { size: 14 })
        pen.key({ title: 'speed', from: 'slow', to: 'fast' })
      }
    }),
  tests: [{ fact: 'The middle is still', run: (c) => c({ k: 2 }).flow(0, 0).every((v) => v === 0) }]
})
`
  }
]

export const BAD: Fixture[] = [
  {
    name: 'uses storage, which a lesson refuses',
    facts: 1,
    js: `localStorage.setItem('a', '1')
      visual({ compute: () => 1, draw: (ui) => ui.text('t', 'x'), ${fine} })`,
    problem: /sandboxed|storage/i
  },
  {
    name: 'loops when it is made narrower',
    facts: 1,
    js: `addEventListener('resize', () => { while (true) {} })
      visual({ compute: () => 1, draw: (ui) => ui.text('t', 'x'), ${fine} })`,
    problem: /stopped answering/
  },
  {
    name: 'too wide on step 2 only',
    facts: 1,
    js: `visual({ steps: [{ say: 'a' }, { say: 'b' }], compute: (p, i) => i,
      draw: (ui, i) => ui.box('b', (el) => { el.innerHTML = '<div style="width: ' + (i ? 900 : 50) + 'px">x</div>' }), ${fine} })`,
    problem: /On step 2, at 640 pixels wide/
  },
  {
    name: 'label cut off on step 2',
    facts: 1,
    js: `visual({ steps: [{ say: 'a' }, { say: 'b' }], compute: (p, i) => i,
      draw: (ui, i) => ui.box('b', (el) => { el.innerHTML =
        '<svg viewBox="0 0 300 100" width="300"><text y="50" x="' + (i ? 270 : 10) + '">Demand</text></svg>' }), ${fine} })`,
    problem: /^On step 2: "Demand" is cut off/
  },
  { name: 'error on load', facts: 1, js: 'nope()', problem: /On opening: .*nope/ },
  {
    name: 'error on step 3',
    facts: 1,
    js: `visual({ steps: [{ say: 'a' }, { say: 'b' }, { say: 'c' }], compute: (p, i) => i,
      draw: (ui, i) => { ui.text('t', 'x'); if (i === 2) nope() }, ${fine} })`,
    problem: /^On step 3: .*nope/
  },
  {
    name: 'watch with an error half way through its second scene',
    facts: 1,
    js: `visual({ kind: 'watch', steps: [{ say: 'a', ms: 400 }, { say: 'b', ms: 400 }],
      compute: (p, i) => i,
      draw: (ui, i, p, step, t) => { ui.text('t', 'x'); if (i === 1 && t === 0.5) nope() }, ${fine} })`,
    problem: /^On step 2: .*nope/
  },
  {
    name: 'blank',
    facts: 1,
    js: `visual({ compute: () => 1, draw: () => {}, ${fine} })`,
    problem: /blank/
  },
  {
    name: 'a canvas left blank',
    facts: 1,
    js: `visual({ compute: () => 1, draw: (ui) => ui.canvas('c', { draw: () => {} }), ${fine} })`,
    problem: /blank/
  },
  {
    name: 'a canvas of its own left blank',
    facts: 1,
    js: `visual({ compute: () => 1, draw: (ui) => ui.box('b', (el) => {
      if (!el.firstChild) el.append(document.createElement('canvas')) }), ${fine} })`,
    problem: /blank/
  },
  {
    name: 'too wide',
    facts: 1,
    js: `visual({ compute: () => 1, draw: (ui) => ui.box('b', (el) => {
      el.innerHTML = '<div class="mine" style="width:500px">wide</div>' }), ${fine} })`,
    problem: /At 380 pixels wide, .*mine.* sticks out/
  },
  {
    name: 'failing fact',
    facts: 1,
    js: `visual({ compute: () => 3, draw: (ui) => ui.text('t', 'x'),
      tests: [{ fact: 'it is four', run: (c) => c() === 4 }] })`,
    problem: /it is four/
  },
  {
    name: 'outside address',
    facts: 1,
    js: `visual({ compute: () => 1, draw: (ui) => ui.box('b', (el) => {
      el.innerHTML = 'x<img src="https://example.com/a.png" alt="">' }), ${fine} })`,
    problem: /example\.com/
  },
  { name: 'loop at load', facts: 1, js: 'while (true) {}', problem: /did not finish loading/ },
  {
    name: 'loop after a control moves',
    facts: 1,
    js: `visual({ params: { n: { type: 'slider', label: 'n', min: 0, max: 5, value: 1 } }, compute: (p) => p.n,
      draw: (ui, n) => { ui.text('t', 'x'); while (n === 5) {} }, ${fine} })`,
    problem: /With n = 5: the page stopped answering/
  }
]
