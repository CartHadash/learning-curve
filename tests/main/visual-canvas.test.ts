/**
 * The canvas and its blocks (src/visual-kit/show*.js), in jsdom: what the helpers work out, what
 * a config may not be, looping, stills, and which pages get the canvas at all. jsdom cannot paint,
 * so the pixels, sizes, resizing, replay and Reduce Motion are tried in hidden Electron windows by
 * `npm run check:visuals`.
 */
import { describe, expect, it } from 'vitest'
import { usesCanvas, visualPage } from '../../src/main/engine/visual-page'
import { handClock, openVisual, type OpenVisual } from './visual-harness'

type Point = [number, number]
interface Show {
  outline(given: string | Point[], n?: number): Point[]
  complex(text: string): (z: Point) => Point
  winding(f: (z: Point) => Point, p: Point, r?: number): number
  charges(list: Array<{ at: Point; q: number }>): (x: number, y: number) => Point
}
interface Kit {
  show: Show
  plot: { fourier(points: Point[], n: number): Array<{ freq: number; r: number }> }
  LC: { lap: number; words: { show: Record<string, string> } }
}
const kitOf = (v: OpenVisual): Kit => v.window as unknown as Kit
/** The kit with its canvas, in a page that draws nothing. */
const kit = (): Kit => kitOf(openVisual('// ui.canvas'))
const near = (a: number[], b: number[], digits = 9): void =>
  a.forEach((x, i) => expect(x, `at ${i}`).toBeCloseTo(b[i], digits))

describe('which pages get the canvas', () => {
  it('only a page that draws on one, or calls its helpers', () => {
    expect(usesCanvas("ui.canvas('c', { draw })")).toBe(true)
    expect(usesCanvas("const f = show.complex('z^2')")).toBe(true)
    expect(usesCanvas("ui.plane('p', { items: [] })")).toBe(false)
    const plain = visualPage({ title: 't', code: { js: 'visual({})', css: '' }, language: 'en' })
    const rich = visualPage({ title: 't', code: { js: '// ui.canvas', css: '' }, language: 'en' })
    expect(plain).not.toContain('LC.canvas')
    expect(rich).toContain('LC.canvas')
  })

  it("speaks the lesson's language on the canvas too", () => {
    const ru = kitOf(openVisual('// ui.canvas', { language: 'ru' }))
    expect(ru.LC.words.show).toEqual({
      strength: 'сила поля',
      weak: 'слабее',
      strong: 'сильнее',
      angle: 'аргумент f(z)'
    })
    expect(kit().LC.words.show.angle).toBe('angle of f(z)')
  })
})

describe('show.outline', () => {
  it('spreads a path evenly, centres it, and turns its y to go up', () => {
    const square = kit().show.outline('M 0 0 L 4 0 L 4 4 L 0 4 Z', 16)
    expect(square).toHaveLength(16)
    near(square[0], [-2, 2]) // (0, 0) at the top left in SVG
    near(square[1], [-1, 2]) // the next one a quarter of a side to the right
    const meanX = square.reduce((a, p) => a + p[0], 0) / 16
    expect(meanX).toBeCloseTo(0, 9)
  })

  it('reads small letters, H and V, curves, and points given as a list', () => {
    const { outline } = kit().show
    const big = outline('M 0 0 L 4 0 L 4 4 L 0 4 Z', 16)
    near(outline('m 0 0 h 4 v 4 h -4 z', 16).flat(), big.flat())
    near(
      outline(
        [
          [0, 4],
          [4, 4],
          [4, 0],
          [0, 0]
        ],
        16
      ).flat(),
      big.flat()
    )
    const round = outline('M 0 -1 C 0.55 -1 1 -0.55 1 0 S 0.55 1 0 1 Q -1 1 -1 0 T 0 -1 Z', 64)
    for (const [x, y] of round) expect(Math.hypot(x, y)).toBeGreaterThan(0.6)
  })

  it('refuses what is not one closed outline, saying why', () => {
    const { outline } = kit().show
    expect(() => outline('M 0 0 A 1 1 0 0 1 2 0 Z')).toThrow(/arcs/)
    expect(() => outline('M 0 0 L 1 0 L 1 1 Z M 5 5 L 6 5 L 6 6 Z')).toThrow(/only one M/)
    expect(() => outline('L 1 1 L 2 0 Z')).toThrow(/start with M/)
    expect(() => outline('M 0 0 L 1 0 L 1 <script>')).toThrow(/cannot hold/)
    expect(() => outline('M 0 0 L 1 0 L')).toThrow(/all its numbers/)
    expect(() => outline('M 0 0 L 0 0 Z')).toThrow(/three different points/)
    expect(() => outline('nope' as never, 4)).toThrow(/8 to 1024/)
  })

  it('gives plot.fourier what it needs: its circles come back to the outline', () => {
    const k = kit()
    const star = k.show.outline(
      'M 0 -10 L 3 -3 L 10 -3 L 4 2 L 6 9 L 0 5 L -6 9 L -4 2 L -10 -3 L -3 -3 Z'
    )
    const terms = k.plot.fourier(star, 256)
    expect(terms.length).toBe(256)
    expect(terms.filter((c) => c.freq === 0)[0].r).toBeLessThan(1e-9) // centred
  })
})

describe('show.complex', () => {
  const at = (text: string, z: Point): Point => kit().show.complex(text)(z)

  it('works out complex functions written as text', () => {
    near(at('(z^3 - 1) / z^2', [2, 0]), [1.75, 0])
    near(at('exp(i*pi)', [0, 0]), [-1, 0])
    near(at('e^(i pi)', [0, 0]), [-1, 0])
    near(at('sqrt(-1)', [0, 0]), [0, 1])
    near(at('2z + 3i', [1, 1]), [2, 5])
    near(at('(z - 1)(z + 1)', [0, 1]), [-2, 0])
    near(at('-z^2', [0, 1]), [1, 0]) // the power first, then the minus
    near(at('z^-1', [0, 2]), [0, -0.5])
    near(at('conj(z) * z', [3, 4]), [25, 0])
    near(at('sin(z)^2 + cos(z)^2', [0.3, 0.7]), [1, 0])
    near(at('log(z)', [-1, 0]), [0, Math.PI])
    near(at('z ** 2 − 1', [2, 0]), [3, 0]) // ** and a real minus are read too
    near(at('tanh(z)', [0, 0]), [0, 0])
  })

  it('reads only its own small language, saying what it knows', () => {
    const { complex } = kit().show
    expect(() => complex('alert(1)')).toThrow(
      /"alert", which it does not know: it knows z, i, pi, e/
    )
    expect(() => complex('constructor')).toThrow(/does not know/)
    expect(() => complex('(z + 1')).toThrow(/never closed/)
    expect(() => complex('sin z')).toThrow(/without brackets/)
    expect(() => complex('z; 1')).toThrow(/cannot read/)
    expect(() => complex('z +')).toThrow(/ends too soon/)
    expect(() => complex('z )')).toThrow(/extra/)
    expect(() => complex('')).toThrow(/as text/)
    expect(() => complex('z+'.repeat(120) + 'z')).toThrow(/longer than 200/)
  })

  it('finds the order of zeros and poles by how often f turns round 0', () => {
    const k = kit()
    const f = k.show.complex('(z^3 - 1) / z^2')
    const w: Point = [-0.5, Math.sqrt(3) / 2]
    expect(k.show.winding(f, [1, 0])).toBe(1)
    expect(k.show.winding(f, w)).toBe(1)
    expect(k.show.winding(f, [0, 0])).toBe(-2)
    expect(k.show.winding(f, [0.5, 0.5])).toBe(0)
    expect(k.show.winding(k.show.complex('(z - 1)^3'), [1, 0])).toBe(3)
  })
})

describe('show.charges', () => {
  it('is the field of point charges, falling off as 1 over distance squared', () => {
    const { charges } = kit().show
    const one = charges([{ at: [0, 0], q: 2 }])
    near(one(1, 0), [2, 0])
    near(one(0, 2), [0, 0.5])
    const pair = charges([
      { at: [-1, 0], q: 1 },
      { at: [1, 0], q: -1 }
    ])
    expect(pair(0, 0)[0]).toBeGreaterThan(0) // from + to −
    const alike = charges([
      { at: [-1, 0], q: 1 },
      { at: [1, 0], q: 1 }
    ])
    expect(Math.hypot(...alike(0, 0))).toBeLessThan(1e-12)
    expect(() => charges([{ at: [0, 0] } as never])).toThrow(/a number q/)
  })
})

describe('ui.canvas', () => {
  const one = (draw: string, extra = ''): OpenVisual =>
    openVisual(`visual({ ${extra} compute: () => 1, draw: (ui) => ui.canvas('c', ${draw}) })`)

  it('lays out a centred stage of the right shape, named for a screen reader', () => {
    const v = one(
      "{ x: [-4, 4], y: [-2, 2], alt: 'A field.', draw: (pen) => pen.line([[0, 0], [1, 1]]) }"
    )
    expect(v.probe.errors).toEqual([])
    const stage = v.document.querySelector('.sp-stage') as HTMLElement
    expect(stage.getAttribute('role')).toBe('img')
    expect(stage.getAttribute('aria-label')).toBe('A field.')
    expect(stage.style.width).toBe('560px')
    expect(stage.style.height).toBe('280px')
    expect(stage.closest('.lc-own')).not.toBeNull()
  })

  it('fits ranges round the points it is given, with the same room on every side', () => {
    const v = openVisual(`
      let seen
      visual({ compute: () => 1, draw: (ui) => ui.canvas('c', { fit: [[0, 0], [10, 0], [10, 5]],
        draw: (pen) => { seen = [pen.x, pen.y] } }) })
      window.seen = () => seen`)
    const [x, y] = (v.window as unknown as { seen(): Point[] }).seen()
    near([...x, ...y], [-1.4, 11.4, -1.4, 6.4])
  })

  it('hands the pen the watch’s scene and time, and the tip of its circles', () => {
    const v = openVisual(`
      const all = plot.fourier(show.outline('M 0 0 L 4 0 L 2 3 Z'), 256).filter((c) => c.freq)
      window.seen = []
      visual({ kind: 'watch', steps: [{ say: 'a', ms: 1000 }, { say: 'b', ms: 1000 }],
        compute: () => ({ terms: all.slice(0, 9) }),
        draw: (ui, s, p, step, t) => ui.canvas('c', { draw: (pen) => {
          window.seen.push([pen.step, pen.t, pen.circles(s.terms, t), plot.epicycles(s.terms, t).at(-1)])
        } }) })`)
    v.probe.goto(1)
    const seen = (v.window as unknown as { seen: Array<[number, number, Point, Point]> }).seen
    expect(seen.at(-1)!.slice(0, 2)).toEqual([1, 1])
    near(seen.at(-1)![2], seen.at(-1)![3])
    expect(v.probe.errors).toEqual([])
  })

  it('says what is wrong with a config', () => {
    const cases: Array<[string, RegExp]> = [
      ['{}', /needs draw/],
      ['{ x: [4, -4], draw: () => {} }', /smallest first/],
      ["{ fit: [[0, 'a']], draw: () => {} }", /fit is a list of points/],
      ["{ draw: (pen) => pen.swarm('s', (x, y) => [1, 0], { count: 10 }) }", /100 to 6000/],
      ['{ draw: (pen) => pen.swarm((x, y) => [1, 0]) }', /needs a name/],
      ['{ draw: (pen) => pen.fieldLines() }', /needs a field/],
      ['{ draw: (pen) => pen.heatmap(1) }', /needs a function/],
      ["{ draw: (pen) => pen.complex('z^2') }", /show.complex/],
      ['{ draw: (pen) => pen.circles([{}], 0) }', /plot.fourier/],
      ['{ draw: (pen) => pen.charge({ at: [0, 0] }) }', /needs \{ at/],
      ['{ draw: (pen) => pen.view().line([[0, 0]]) }', /\[x, y, z\]/]
    ]
    for (const [config, problem] of cases) {
      const v = one(config)
      expect(v.probe.errors.join(), config).toMatch(problem)
    }
  })

  it('a still has nothing to move or answer, so it can stand alone over the whole window', () => {
    const still = one('{ draw: () => {} }')
    expect(still.document.querySelector('main')!.hasAttribute('data-still')).toBe(true)
    const hands = one(
      '{ draw: () => {} }',
      "params: { a: { type: 'slider', label: 'a', min: 0, max: 1, value: 0 } },"
    )
    expect(hands.document.querySelector('main')!.hasAttribute('data-still')).toBe(false)
    const stepped = one('{ draw: () => {} }', "steps: [{ say: 'a' }, { say: 'b' }],")
    expect(stepped.document.querySelector('main')!.hasAttribute('data-still')).toBe(false)
  })
})

describe('a watch that loops', () => {
  const show = `
    window.frames = []
    visual({ kind: 'watch', loop: true,
      steps: [{ say: 'One.', ms: 1000, hold: 0 }, { say: 'Two.', ms: 1000, hold: 0 }],
      compute: (p, step) => step,
      draw: (ui, s, p, step, t) => { window.frames.push([step, t, LC.lap]); ui.text('t', 'x') } })`
  const last = (v: OpenVisual): [number, number, number] =>
    (v.window as unknown as { frames: Array<[number, number, number]> }).frames.at(-1)!

  it('goes round again after its last scene, counting the laps, until it is paused', () => {
    const clock = handClock()
    const v = openVisual(show, { before: clock.install })
    clock.see(true)
    clock.advance(500 + 2300)
    expect(last(v)[0]).toBe(0)
    expect(last(v)[2]).toBe(1)
    expect(v.document.querySelector('main')!.hasAttribute('data-ended')).toBe(false)
    expect(v.button('Pause')).toBeTruthy()
    clock.advance(2000)
    expect(last(v)[2]).toBe(2)
    v.button('Replay').click()
    expect(last(v)).toEqual([0, 0, 0])
    v.button('Pause').click()
    const at = last(v)
    clock.advance(3000)
    expect(last(v)).toEqual(at)
  })

  it('with Reduce Motion it plays once and stays still at the end', () => {
    const clock = handClock({ reduce: true })
    const v = openVisual(show, { before: clock.install })
    clock.see(true)
    clock.advance(6000)
    expect(last(v)).toEqual([1, 1, 0])
    expect(v.document.querySelector('main')!.hasAttribute('data-ended')).toBe(true)
  })

  it('only a watch can loop', () => {
    const v = openVisual(
      "visual({ loop: true, compute: () => 1, draw: (ui) => ui.text('t', 'x') })"
    )
    expect(v.probe.errors.join()).toMatch(/Only a watch can loop/)
  })
})
