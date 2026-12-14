import { describe, expect, it } from 'vitest'
import { openVisual } from './visual-harness'

interface Placed {
  width: number
  height: number
  boxes: Record<string, { x: number; y: number; w: number; h: number }>
}
const LC = (
  openVisual('visual({ compute: () => 1, draw: () => {} })').window as unknown as {
    LC: { placeNodes(nodes: unknown[], links: unknown[], layout: string): Placed }
  }
).LC

const ids = (s: string): Array<{ id: string; label: string }> =>
  [...s].map((id) => ({ id, label: id }))
const links = (s: string): Array<{ from: string; to: string }> =>
  s.split(' ').map((l) => ({ from: l[0], to: l[1] }))

const overlap = (p: Placed): boolean => {
  const all = Object.values(p.boxes)
  return all.some((a, i) =>
    all.some(
      (b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    )
  )
}
const inside = (p: Placed): boolean =>
  Object.values(p.boxes).every(
    (b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= p.width && b.y + b.h <= p.height
  )

describe('placing nodes', () => {
  it('a row keeps its order', () => {
    const p = LC.placeNodes(ids('abcd'), links('ab bc cd'), 'row')
    const xs = 'abcd'.split('').map((id) => p.boxes[id].x)
    expect([...xs].sort((a, b) => a - b)).toEqual(xs)
    expect(new Set(Object.values(p.boxes).map((b) => b.y)).size).toBe(1)
    expect(overlap(p)).toBe(false)
  })

  it('a tree puts every parent above its children, centred, with nothing overlapping', () => {
    const p = LC.placeNodes(ids('abcdefg'), links('ab ac bd be cf cg'), 'tree')
    for (const { from, to } of links('ab ac bd be cf cg'))
      expect(p.boxes[from].y + p.boxes[from].h).toBeLessThan(p.boxes[to].y)
    const mid = (id: string): number => p.boxes[id].x + p.boxes[id].w / 2
    expect(mid('a')).toBeCloseTo((mid('b') + mid('c')) / 2)
    expect(overlap(p)).toBe(false)
    expect(inside(p)).toBe(true)
  })

  it('across puts what points on the left of what it points at', () => {
    const p = LC.placeNodes(ids('abx'), links('ax bx'), 'across')
    expect(p.boxes.a.x + p.boxes.a.w).toBeLessThan(p.boxes.x.x)
    expect(p.boxes.b.x).toBe(p.boxes.a.x)
    expect(overlap(p)).toBe(false)
  })

  it.each(['row', 'tree', 'layers', 'across', 'free'])(
    'a loop, a lone node and a link to nowhere all end well in %s',
    (layout) => {
      const p = LC.placeNodes(ids('abcz'), links('ab bc ca aq'), layout)
      expect(Object.keys(p.boxes).sort()).toEqual(['a', 'b', 'c', 'z'])
      expect(inside(p)).toBe(true)
      if (layout !== 'free') expect(overlap(p)).toBe(false)
    }
  )

  it('a node with two parents is placed once', () => {
    const p = LC.placeNodes(ids('abcd'), links('ab ac bd cd'), 'tree')
    expect(overlap(p)).toBe(false)
    expect(p.boxes.d.y).toBeGreaterThan(p.boxes.b.y)
  })

  it('free uses the places it is given', () => {
    const p = LC.placeNodes(
      [
        { id: 'a', label: 'a', at: [0, 0] },
        { id: 'b', label: 'b', at: [1, 1] }
      ],
      [],
      'free'
    )
    expect(p.boxes.a.x).toBeLessThan(p.boxes.b.x)
    expect(p.boxes.a.y).toBeLessThan(p.boxes.b.y)
    expect(inside(p)).toBe(true)
  })

  it('no nodes at all is an empty picture, not an error', () => {
    for (const layout of ['row', 'tree', 'layers', 'across', 'free'])
      expect(LC.placeNodes([], [], layout).boxes).toEqual({})
  })
})

describe('ui.nodes', () => {
  const page = `
visual({
  params: { n: { type: 'slider', label: 'n', min: 0, max: 1, value: 0 } },
  compute: (p) => p.n,
  draw: (ui, n) => ui.nodes('g', {
    layout: 'row',
    nodes: [
      { id: 'a', label: 'a long label that has to wrap over lines', on: n === 1 },
      { id: 'b', label: 'b', faint: true, note: 'distance 4' }
    ],
    links: [{ from: 'a', to: 'b', label: 'next', on: n === 1 }, { from: 'b', to: 'a', arrow: false }, { from: 'a', to: 'a' }]
  })
})`

  it('wraps a long label and keeps every word of it', () => {
    const v = openVisual(page)
    const lines = [...v.document.querySelectorAll('[data-node="a"] tspan')].map(
      (t) => t.textContent
    )
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join(' ')).toBe('a long label that has to wrap over lines')
    expect(v.document.querySelector('[data-node="b"]')!.textContent).toContain('distance 4')
  })

  it('says in words what is linked to what', () => {
    const v = openVisual(page)
    const name = v.document.querySelector('svg')!.getAttribute('aria-label')!
    expect(v.document.querySelector('svg')!.getAttribute('role')).toBe('img')
    expect(name).toContain('→ b (next)')
  })

  it('marks what is active with a thicker line as well as colour', () => {
    const v = openVisual(page)
    const width = (): number =>
      Number(v.document.querySelector('[data-node="a"] rect')!.getAttribute('stroke-width'))
    const before = width()
    v.probe.set('n', 1)
    expect(width()).toBeGreaterThan(before)
    expect(v.probe.errors).toEqual([])
  })

  it('refuses a layout it does not have', () => {
    const v = openVisual(
      "visual({ compute: () => 1, draw: (ui) => ui.nodes('g', { layout: 'spiral', nodes: [] }) })"
    )
    expect(v.probe.errors.join()).toContain('spiral')
  })
})

describe('labels on the lines', () => {
  const two = [
    { id: 'a', label: 'Ready' },
    { id: 'b', label: 'On' }
  ]
  it.each([
    [
      'both ways in a row',
      'row',
      [
        ['a', 'b', 'run'],
        ['b', 'a', 'pause']
      ]
    ],
    [
      'both ways in layers',
      'layers',
      [
        ['a', 'b', 'press'],
        ['b', 'a', 'press']
      ]
    ],
    [
      'back to itself',
      'row',
      [
        ['a', 'b', ''],
        ['b', 'b', 'a, b']
      ]
    ],
    ['wider than the boxes', 'layers', [['a', 'b', 'most members agree']]],
    ['over the others', 'free', [['a', 'b', 'x']]]
  ])('%s stay inside the picture', (_, layout, all) => {
    const v = openVisual(`visual({ compute: () => 1, draw: (ui) => ui.nodes('n', {
      layout: '${layout}', nodes: ${JSON.stringify(two)},
      links: ${JSON.stringify(all.map(([from, to, label]) => ({ from, to, label })))} }) })`)
    const svg = v.document.querySelector('.lc-nodes svg')!
    const [x, y, w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number)
    const labels = [...svg.querySelectorAll('.lc-link text')]
    expect(labels.length).toBeGreaterThan(0)
    for (const t of labels) {
      const half = (t.textContent!.length * 7.4) / 2
      const [cx, base] = ['x', 'y'].map((k) => Number(t.getAttribute(k)))
      expect(cx - half).toBeGreaterThanOrEqual(x)
      expect(cx + half).toBeLessThanOrEqual(x + w)
      expect(base - 11).toBeGreaterThanOrEqual(y)
      expect(base + 4).toBeLessThanOrEqual(y + h)
    }
  })
})
