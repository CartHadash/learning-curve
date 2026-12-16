import { describe, expect, it } from 'vitest'
import { openVisual } from './visual-harness'

type Point = [number, number]
type Matrix = [[number, number], [number, number]]
interface Term {
  freq: number
  r: number
  phase: number
}
interface Plot {
  math(text: string): string
  apply(m: Matrix, p: Point): Point
  det(m: Matrix): number
  turn(p: Point, angle: number, about?: Point): Point
  polar(r: number, angle: number): Point
  cmul(a: Point, b: Point): Point
  slope(f: (x: number) => number, x: number): number
  tangent(f: (x: number) => number, x: number): [Point, Point]
  riemann(
    f: (x: number) => number,
    a: number,
    b: number,
    n: number,
    rule?: string
  ): { bars: Array<[number, number, number]>; sum: number }
  integral(f: (x: number) => number, a: number, b: number, n?: number): number
  fourier(points: Point[], count?: number): Term[]
  epicycles(terms: Term[], t: number): Point[]
  along(points: Point[], f: number, closed?: boolean): Point
  regular(n: number, r: number, centre?: Point, start?: number): Point[]
  ring(centre: Point, r: number, n?: number): Point[]
  seeded(seed: number): () => number
  bounce(x0: number, v: number, lo: number, hi: number, t: number): number
}

const plot = (
  openVisual('visual({ compute: () => 1, draw: () => {} })').window as unknown as { plot: Plot }
).plot
const close = (a: number, b: number, within = 1e-6): boolean => Math.abs(a - b) <= within
const same = (p: number[], q: number[], within = 1e-6): boolean =>
  p.length === q.length && p.every((v, i) => close(v, q[i], within))

describe('maths words', () => {
  it('raises and lowers, leans single letters and keeps words upright', () => {
    const m = plot.math('f(x) = x^2')
    expect(m).toContain('<tspan font-style="italic">f</tspan>')
    expect(m).toContain('<tspan baseline-shift="super" font-size="72%">2</tspan>')
    expect(plot.math('sin x')).toMatch(/^sin <tspan font-style="italic">x<\/tspan>$/)
    expect(plot.math('a_{n+1}')).toContain('baseline-shift="sub"')
    expect(plot.math('e^{-x}')).toContain('−')
  })

  it('names Greek letters and symbols, and a minus is a real minus', () => {
    expect(plot.math('2\\pi r')).toContain('π')
    expect(plot.math('\\Delta x \\to 0')).toContain('Δ')
    expect(plot.math('\\Delta x \\to 0')).toContain('→')
    expect(plot.math('-3')).toBe('−3')
    expect(plot.math('x-axis')).toContain('-axis')
  })

  it('keeps units upright, after a number or inside \\text', () => {
    expect(plot.math('4 m')).toBe('4 m')
    expect(plot.math('9.81 m/s^2')).toBe(
      '9.81 m/s<tspan baseline-shift="super" font-size="72%">2</tspan>'
    )
    expect(plot.math('t (\\text{s})')).toBe('<tspan font-style="italic">t</tspan> (s)')
    expect(plot.math('\\lambda = 4 m')).toContain('4 m')
  })

  it('never lets a tag through', () => {
    const m = plot.math('<script>alert(1)</script> & x')
    expect(m).not.toContain('<script')
    expect(m).toContain('&lt;')
    expect(m).toContain('&amp;')
  })
})

describe('maths helpers', () => {
  it('matrices act on points, and the determinant is the change of area', () => {
    expect(
      plot.apply(
        [
          [2, 1],
          [0, 1]
        ],
        [1, 1]
      )
    ).toEqual([3, 1])
    expect(
      plot.det([
        [2, 1],
        [0, 1]
      ])
    ).toBe(2)
    expect(
      plot.det([
        [1, 2],
        [2, 4]
      ])
    ).toBe(0)
  })

  it('turns, polar points and complex products agree', () => {
    expect(same(plot.turn([1, 0], Math.PI / 2), [0, 1])).toBe(true)
    expect(same(plot.turn([2, 1], Math.PI, [1, 1]), [0, 1])).toBe(true)
    expect(same(plot.polar(2, Math.PI), [-2, 0])).toBe(true)
    // i times i is -1; (1 + i) times itself is 2i.
    expect(plot.cmul([0, 1], [0, 1])).toEqual([-1, 0])
    expect(plot.cmul([1, 1], [1, 1])).toEqual([0, 2])
  })

  it('slopes and tangents', () => {
    expect(
      close(
        plot.slope((x) => x * x, 3),
        6,
        1e-4
      )
    ).toBe(true)
    const [a, b] = plot.tangent((x) => x * x, 1)
    expect(a).toEqual([1, 1])
    expect(same(b, [2, 3], 1e-4)).toBe(true)
  })

  it('Riemann sums close in on the integral', () => {
    const f = (x: number): number => x * x
    const left = plot.riemann(f, 0, 1, 4, 'left')
    expect(left.bars).toHaveLength(4)
    expect(left.bars[1]).toEqual([0.25, 0.5, 0.0625])
    expect(close(left.sum, 0.21875)).toBe(true)
    expect(close(plot.riemann(f, 0, 1, 4, 'right').sum, 0.46875)).toBe(true)
    expect(close(plot.riemann(f, 0, 1, 400).sum, 1 / 3, 1e-5)).toBe(true)
    expect(close(plot.integral(f, 0, 1), 1 / 3, 1e-9)).toBe(true)
    expect(close(plot.integral(Math.sin, 0, Math.PI), 2, 1e-9)).toBe(true)
    expect(() => plot.riemann(f, 0, 1, 4, 'top')).toThrow(/left, mid or right/)
  })

  it('a circle is one circle; its epicycles draw it back', () => {
    const circle = plot.ring([0, 0], 2, 64)
    const terms = plot.fourier(circle, 5)
    expect(terms[0].freq).toBe(1)
    expect(close(terms[0].r, 2)).toBe(true)
    expect(close(terms[1].r, 0)).toBe(true)
    for (const t of [0, 0.25, 0.6]) {
      const tip = plot.epicycles(terms, t).at(-1)!
      expect(close(Math.hypot(tip[0], tip[1]), 2, 1e-6)).toBe(true)
    }
  })

  it('enough epicycles pass through every point of a square', () => {
    const corners: Point[] = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1]
    ]
    const square = Array.from({ length: 40 }, (_, i) => {
      const side = Math.floor(i / 10)
      const f = (i % 10) / 10
      const [a, b] = [corners[side], corners[(side + 1) % 4]]
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] as Point
    })
    const terms = plot.fourier(square, 40)
    for (const i of [0, 7, 23]) {
      const tip = plot.epicycles(terms, i / 40).at(-1)!
      expect(same(tip, square[i], 1e-9)).toBe(true)
    }
  })

  it('a point along a line, shapes as points, and a bounce inside a box', () => {
    expect(
      plot.along(
        [
          [0, 0],
          [4, 0]
        ],
        0.25
      )
    ).toEqual([1, 0])
    const tri = plot.regular(3, 1)
    expect(tri).toHaveLength(3)
    expect(same(tri[0], [0, 1])).toBe(true)
    const round = plot.ring([1, 1], 1, 8)
    expect(round).toHaveLength(8)
    expect(same(round[0], [2, 1])).toBe(true)
    expect(same(round[2], [1, 2])).toBe(true)
    expect(plot.bounce(0, 1, 0, 2, 1.5)).toBe(1.5)
    expect(plot.bounce(0, 1, 0, 2, 3)).toBe(1)
    expect(plot.bounce(0, -1, 0, 2, 0.5)).toBe(0.5)
  })

  it('the same seed gives the same numbers, all from 0 up to 1', () => {
    const a = plot.seeded(7)
    const b = plot.seeded(7)
    const xs = Array.from({ length: 50 }, () => a())
    expect(Array.from({ length: 50 }, () => b())).toEqual(xs)
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true)
  })
})

const page = (items: string, extra = ''): ReturnType<typeof openVisual> =>
  openVisual(`visual({
    params: { a: { type: 'slider', label: 'a', min: -2, max: 2, step: 0.5, value: 1 },
              b: { type: 'slider', label: 'b', min: -2, max: 2, step: 0.5, value: 0 } },
    compute: (p) => p,
    draw: (ui, s) => ui.plane('p', { x: [-3, 3], y: [-3, 3], ${extra} items: ${items} })
  })`)

describe('the plane', () => {
  it('draws every kind of item without an error', () => {
    const v = page(`[
      { warp: [[1, s.a], [0, 1]] },
      { area: (x) => x * x / 3, from: 0, to: 2, label: 'A' },
      { bars: plot.riemann((x) => x, 0, 2, 4).bars, look: 'second' },
      { fn: (x) => 1 / x, label: 'y = 1/x' },
      { curve: plot.ring([0, 0], 1), closed: true, smooth: true, fill: true },
      { curve: [[0, 0], [1, 1], [2, 0]], fade: true },
      { line: plot.tangent((x) => x * x, 1), through: true, dash: true },
      { circle: [0, 0], r: 2, look: 'faint' },
      { angle: [0, 0], from: 0, to: 1, label: '\\\\theta' },
      { spring: [[-3, 2], [-1, 2]] },
      { vector: [s.a, 1], label: 'u', look: 'good' },
      { dots: [[1, 1], [2, 2]] },
      { dot: [s.a, s.b], drag: ['a', 'b'], label: 'P' },
      { text: 'x^2', at: [2, -2] }
    ]`)
    expect(v.probe.errors).toEqual([])
    const svg = v.document.querySelector('.lc-plot svg')!
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 360 \d+$/)
    expect(svg.querySelectorAll('path').length).toBeGreaterThan(10)
    expect(svg.getAttribute('aria-label')).toContain('y = 1/x')
    expect(svg.textContent).toContain('θ')
  })

  it('fades words with their item, for a watch that brings them in', () => {
    const v = page(
      `[{ text: 'later', at: [0, 1], opacity: 0.25 }, { dot: [1, 1], label: 'P', opacity: 0.5 }]`
    )
    const words = [...v.document.querySelectorAll('.lc-word')]
    expect(words.map((w) => [w.textContent, w.getAttribute('opacity')])).toEqual([
      ['later', '0.25'],
      ['P', '0.5']
    ])
  })

  it('keeps one unit the same length both ways when it can, so circles stay round', () => {
    const v = page(`[{ circle: [0, 0], r: 1 }]`)
    const e = v.document.querySelector('.lc-plot ellipse')!
    expect(e.getAttribute('rx')).toBe(e.getAttribute('ry'))
  })

  it('keeps circles round in a square scene, as a Fourier picture has', () => {
    const v = openVisual(`visual({ compute: () => 1,
      draw: (ui) => ui.scene('s', { x: [-2, 2], y: [-2, 2], items: [{ circle: [0, 0], r: 1 }] }) })`)
    const e = v.document.querySelector('.lc-plot ellipse')!
    expect(e.getAttribute('rx')).toBe(e.getAttribute('ry'))
  })

  it('a drawing that would be too tall gets narrower instead of squashed', () => {
    const v = openVisual(`visual({ compute: () => 1,
      draw: (ui) => ui.plane('p', { x: [0, 2], y: [0, 10], items: [{ circle: [1, 5], r: 1 }] }) })`)
    const [, , w, h] = v.document
      .querySelector('.lc-plot svg')!
      .getAttribute('viewBox')!
      .split(' ')
      .map(Number)
    expect(w).toBeLessThan(360)
    expect(h).toBeLessThanOrEqual(450)
    const e = v.document.querySelector('.lc-plot ellipse')!
    expect(e.getAttribute('rx')).toBe(e.getAttribute('ry'))
  })

  it('a graph beside a picture takes its height, and the same heights line up', () => {
    const v = openVisual(`visual({ layout: 'side', compute: () => 1,
      draw: (ui) => {
        ui.scene('turn', { x: [-1.5, 1.5], y: [-1.5, 1.5], items: [{ circle: [0, 0], r: 1 },
          { dot: [0, 1] }] })
        ui.plane('graph', { x: [0, 6.3], y: [-1.5, 1.5], items: [{ fn: Math.sin }, { dot: [1, 1] }] })
      } })`)
    const svgs = [...v.document.querySelectorAll('.lc-plot svg')]
    const boxes = svgs.map((svg) => svg.getAttribute('viewBox')!.split(' ').map(Number))
    expect(boxes[0][2]).toBe(boxes[1][2])
    expect(Math.abs(boxes[0][3] - boxes[1][3])).toBeLessThan(24)
    // y = 1 is drawn at the same height in both.
    const dotY = svgs.map((svg) => Number(svg.querySelector('circle')!.getAttribute('cy')))
    expect(dotY[0]).toBeCloseTo(dotY[1], 1)
  })

  it("keeps a draggable point's name off its ring", () => {
    const v = page(`[{ dot: [0, 0], drag: ['a', 'b'], label: 'S_1(t)' }]`)
    const ring = v.document.querySelector('[data-drag]')!
    const [cx, cy] = ['cx', 'cy'].map((k) => Number(ring.getAttribute(k)))
    const word = v.document.querySelector('.lc-word')!
    expect(Number(word.getAttribute('x'))).toBeGreaterThan(cx + 13)
    expect(Number(word.getAttribute('y'))).toBeLessThan(cy - 13)
  })

  it('stretches a long, flat range to a readable height', () => {
    const v = openVisual(`visual({ compute: () => 1,
      draw: (ui) => ui.plane('p', { x: [0, 100], y: [0, 1], items: [{ fn: (x) => x / 100 }] }) })`)
    const box = v.document.querySelector('.lc-plot svg')!.getAttribute('viewBox')!
    expect(Number(box.split(' ')[3])).toBeGreaterThan(200)
  })

  it('labels ticks, with halves of π when asked', () => {
    const v = openVisual(`visual({ compute: () => 1,
      draw: (ui) => ui.plane('p', { x: [0, 6.3], y: [-1.2, 1.2], pi: true, labels: ['x', 'y'], items: [{ fn: Math.sin }] }) })`)
    const ticks = [...v.document.querySelectorAll('.lc-tick')].map((t) => t.textContent)
    expect(ticks).toEqual(expect.arrayContaining(['π/2', 'π', '3π/2', '2π']))
  })

  it('keeps every word inside its drawing', () => {
    const v = openVisual(`visual({ compute: () => 1,
      draw: (ui) => ui.plane('p', { x: [-2, 2], y: [-2, 2], items: [
        { vector: [2, 2], label: 'a rather long name' }, { dot: [-2, -2], label: 'left' }] }) })`)
    for (const t of v.document.querySelectorAll('.lc-word')) {
      const x = Number(t.getAttribute('x'))
      const w = t.textContent!.length * 14 * 0.56
      const anchor = t.getAttribute('text-anchor')
      const left = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2
      expect(left).toBeGreaterThanOrEqual(2)
      expect(left + w).toBeLessThanOrEqual(358)
    }
  })

  it('says what is wrong with an item it cannot draw', () => {
    const bad = (item: string): string[] =>
      openVisual(`visual({ compute: () => 1, draw: (ui) => ui.plane('p', { items: [${item}] }) })`)
        .probe.errors
    expect(bad('{ colour: 1 }')[0]).toMatch(/needs one of/)
    expect(bad("{ fn: (x) => x, look: 'blue' }")[0]).toMatch(/no look called "blue"/)
    expect(bad('{ vector: 3 }')[0]).toMatch(/A vector is/)
    expect(
      openVisual(`visual({ compute: () => 1, draw: (ui) => ui.plane('p', { x: [2, 1] }) })`).probe
        .errors[0]
    ).toMatch(/x is a range/)
  })

  it('a scene has no axes or ticks', () => {
    const v = openVisual(`visual({ compute: () => 1,
      draw: (ui) => ui.scene('s', { x: [0, 4], y: [0, 2], items: [{ dot: [1, 1] }] }) })`)
    expect(v.document.querySelectorAll('.lc-tick')).toHaveLength(0)
    expect(v.document.querySelector('.lc-plot circle')).not.toBeNull()
  })

  it('a dragged point moves its sliders, snapped to their steps and kept inside them', () => {
    const v = page(`[{ dot: [s.a, s.b], drag: ['a', 'b'] }]`)
    const svg = v.document.querySelector('.lc-plot svg') as SVGSVGElement
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number)
    // Drawn at its own size, so a pixel of the page is a pixel of the drawing.
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: w, height: h }) as DOMRect
    const grab = svg.querySelector('[data-drag]')!
    const send = (type: string, x: number, y: number, on: Element = svg): void => {
      const e = new v.window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y })
      on.dispatchEvent(e)
    }
    const at = (p: Point): Point => {
      // The plane's own mapping: 34 px on the left, 16 on top, 310 px for 6 units.
      const u = (360 - 34 - 16) / 6
      return [34 + (p[0] + 3) * u, 16 + (3 - p[1]) * u]
    }
    send('pointerdown', ...at([1, 0]), grab)
    send('pointermove', ...at([-1.4, 0.8]))
    const shown = (): string =>
      [...v.document.querySelectorAll('output')].map((o) => o.textContent).join()
    expect(shown()).toBe('-1.5,1')
    send('pointermove', ...at([9, -9]))
    expect(shown()).toBe('2,-2')
    send('pointerup', 0, 0)
    send('pointermove', ...at([0, 0]))
    expect(shown()).toBe('2,-2')
    expect(v.probe.errors).toEqual([])
  })

  it('a watch cannot be moved by dragging', () => {
    const v = openVisual(`visual({ kind: 'watch', steps: [{ say: 'x' }], compute: () => 1,
      draw: (ui) => ui.plane('p', { items: [{ dot: [0, 0], drag: ['a'] }] }) })`)
    const w = v.window as unknown as { LC: { change(p: object): void } }
    expect(() => w.LC.change({ a: 1 })).not.toThrow()
    expect(v.probe.errors).toEqual([])
  })

  it('redraws only when the picture changes', () => {
    const v = page(`[{ vector: [s.a, 1] }]`)
    const svg = v.document.querySelector('.lc-plot svg')!
    const first = svg.firstElementChild
    v.probe.set('b', 1) // b is not in the picture
    expect(svg.firstElementChild).toBe(first)
    v.probe.set('a', 2)
    expect(svg.firstElementChild).not.toBe(first)
  })
})
