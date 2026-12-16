import { describe, expect, it } from 'vitest'
import { handClock, openVisual, type OpenVisual } from './visual-harness'

type Point = [number, number]
interface Motion {
  ease: Record<string, (t: number) => number>
  span(t: number, from: number, to: number, ease?: string): number
  mix<T>(a: T, b: T, t: number): T
  length(points: Point[], closed?: boolean): number
  resample(points: Point[], n: number, closed?: boolean): Point[]
  trace(points: Point[], t: number, closed?: boolean): Point[]
  morph(from: Point[], to: Point[], t: number, closed?: boolean): Point[]
  sample(f: (x: number) => number, a: number, b: number, n?: number): Point[]
  path(points: Point[], closed?: boolean): string
  smooth(points: Point[], closed?: boolean): string
  play(name: string, ms: number, draw: (t: number) => void, ease?: string): { stop(): void }
  reduced: boolean
}

const motionOf = (v: OpenVisual): Motion => (v.window as unknown as { motion: Motion }).motion
const plain = (): Motion => motionOf(openVisual(''))
const near = (a: number[], b: number[]): void =>
  a.forEach((x, i) => expect(x, `at ${i}`).toBeCloseTo(b[i], 6))

describe('motion: easing and timing', () => {
  it('every easing starts at 0, ends at 1 and never goes back', () => {
    const m = plain()
    for (const [name, f] of Object.entries(m.ease)) {
      expect(f(0), name).toBe(0)
      expect(f(1), name).toBeCloseTo(1, 12)
      let before = 0
      for (let i = 1; i <= 50; i++) {
        const now = f(i / 50)
        expect(now, `${name} at ${i / 50}`).toBeGreaterThanOrEqual(before - 1e-12)
        before = now
      }
    }
    expect(m.ease.inOut(0.5)).toBeCloseTo(0.5, 12)
  })

  it('a span runs a part of a scene: still before it, done after it', () => {
    const m = plain()
    expect(m.span(0.1, 0.2, 0.6)).toBe(0)
    expect(m.span(0.9, 0.2, 0.6)).toBe(1)
    expect(m.span(0.4, 0.2, 0.6, 'linear')).toBeCloseTo(0.5)
    expect(m.span(0.3, 0.2, 0.6)).toBeLessThan(0.25) // inOut by default: a gentle start
    expect(m.span(0.5, 0.5, 0.5)).toBe(1)
    expect(m.span(0.49, 0.5, 0.5)).toBe(0)
  })

  it('names the easings it has when given one it lacks', () => {
    expect(() => plain().span(0.5, 0, 1, 'bounce')).toThrow(/linear, in, out, inOut/)
  })

  it('mixes numbers, points, lists and objects, and switches words at the middle', () => {
    const m = plain()
    expect(m.mix(2, 6, 0.25)).toBe(3)
    expect(
      m.mix(
        [
          [0, 0],
          [2, 4]
        ],
        [
          [2, 2],
          [4, 0]
        ],
        0.5
      )
    ).toEqual([
      [1, 1],
      [3, 2]
    ])
    expect(m.mix({ x: 0, label: 'a' }, { x: 10, label: 'b' }, 0.4)).toEqual({ x: 4, label: 'a' })
    expect(m.mix({ x: 0, label: 'a' }, { x: 10, label: 'b' }, 0.6)).toEqual({ x: 6, label: 'b' })
    expect(() => m.mix([1, 2], [1], 0.5)).toThrow(/same length/)
  })
})

describe('motion: lines', () => {
  const ell: Point[] = [
    [0, 0],
    [10, 0],
    [10, 10]
  ]
  const square: Point[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10]
  ]

  it('measures a line, open and closed', () => {
    expect(plain().length(ell)).toBe(20)
    expect(plain().length(square, true)).toBe(40)
  })

  it('spreads points evenly along a line', () => {
    const pts = plain().resample(ell, 5)
    expect(pts).toEqual([
      [0, 0],
      [5, 0],
      [10, 0],
      [10, 5],
      [10, 10]
    ])
    // Closed: the last point stops short of the first instead of sitting on it.
    expect(plain().resample(square, 4, true)).toEqual(square)
  })

  it('traces a line from its start, with the tip exactly at t', () => {
    const m = plain()
    expect(m.trace(ell, 0)).toEqual([[0, 0]])
    expect(m.trace(ell, 0.25)).toEqual([
      [0, 0],
      [5, 0]
    ])
    expect(m.trace(ell, 0.75)).toEqual([
      [0, 0],
      [10, 0],
      [10, 5]
    ])
    expect(m.trace(ell, 1).at(-1)).toEqual([10, 10])
    expect(m.trace(ell, 7).at(-1)).toEqual([10, 10])
  })

  it('morphs one shape into another, from the first exactly to the second', () => {
    const m = plain()
    const line: Point[] = [
      [0, 0],
      [20, 0]
    ]
    const start = m.morph(line, ell, 0)
    const end = m.morph(line, ell, 1)
    expect(start).toHaveLength(end.length)
    near(start.at(-1)!, [20, 0])
    near(end.at(-1)!, [10, 10])
    near(m.morph(line, ell, 0.5).at(-1)!, [15, 5])
  })

  it("a closed shape doesn't twist on its way, wherever its points are listed from", () => {
    const m = plain()
    const turned: Point[] = [square[2], square[3], square[0], square[1]]
    // The same square, listed from another corner: half way it is still that square.
    const half = m.morph(square, turned, 0.5, true)
    const same = m.resample(square, half.length, true)
    half.forEach((p, i) => near(p, same[i]))
  })

  it('samples a function, leaving out where it has no value', () => {
    const pts = plain().sample((x) => 1 / x, -1, 1, 5)
    expect(pts.map((p) => p[0])).toEqual([-1, -0.5, 0.5, 1])
  })

  it('writes SVG paths, straight and smooth', () => {
    const m = plain()
    expect(m.path([])).toBe('')
    expect(
      m.path(
        [
          [0, 0],
          [1.234, 2]
        ],
        true
      )
    ).toBe('M0 0 L1.23 2 Z')
    const curve = m.smooth(ell)
    expect(curve.startsWith('M0 0 C')).toBe(true)
    expect(curve.endsWith(' 10 10')).toBe(true)
    // It passes through every point it was given.
    expect(curve.match(/ C/g)).toHaveLength(2)
    expect(curve).toContain(' 10 0 C')
    expect(m.smooth(ell.slice(0, 2))).toBe('M0 0 L10 0')
  })
})

describe('motion: play', () => {
  it('draws every frame along the easing and ends exactly at 1', () => {
    const clock = handClock()
    const v = openVisual('', { before: clock.install })
    const seen: number[] = []
    motionOf(v).play('a', 160, (t) => seen.push(t), 'linear')
    clock.advance(400)
    expect(seen[0]).toBe(0)
    expect(seen.at(-1)).toBe(1)
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(seen.length).toBeGreaterThan(5)
    expect(seen.length).toBeLessThan(15)
  })

  it('a new play under the same name stops the old one', () => {
    const clock = handClock()
    const v = openVisual('', { before: clock.install })
    const first: number[] = []
    const second: number[] = []
    motionOf(v).play('bend', 500, (t) => first.push(t))
    clock.advance(100)
    motionOf(v).play('bend', 200, (t) => second.push(t))
    const stoppedAt = first.length
    clock.advance(1000)
    expect(first).toHaveLength(stoppedAt)
    expect(first.at(-1)).toBeLessThan(1)
    expect(second.at(-1)).toBe(1)
  })

  it('with Reduce Motion it draws the end at once', () => {
    const clock = handClock({ reduce: true })
    const v = openVisual('', { before: clock.install })
    const seen: number[] = []
    expect(motionOf(v).reduced).toBe(true)
    motionOf(v).play('a', 600, (t) => seen.push(t))
    expect(seen).toEqual([1])
  })
})

const show = `
visual({
  kind: 'watch',
  steps: [
    { say: 'A line grows.', ms: 1000, hold: 500 },
    { say: 'It turns.', ms: 1000, hold: 500 },
    { say: 'It stops.', ms: 400 }
  ],
  compute: (p, step) => ({ angle: step * 45 }),
  draw: (ui, s, p, step, t) => {
    log.push({ step, t })
    ui.box('pic', (el) => { el.innerHTML = '<svg viewBox="0 0 10 10"><path d="M0 0 L' + (t * 10) + ' 0"/></svg>' })
  },
  readout: (s) => [['angle', s.angle + '°']],
  tests: [{ fact: 'the last scene is at 90', run: (compute) => compute({}, 2).angle === 90 }]
})`

type Frame = { step: number; t: number }
const frames = (v: OpenVisual): Frame[] => v.window.log as Frame[]
const lastFrame = (v: OpenVisual): Frame => frames(v).at(-1)!

describe('a watch', () => {
  it('has Play and Replay under its picture, and no steps, controls or questions', () => {
    const clock = handClock()
    const v = openVisual(show, { before: clock.install })
    expect(v.probe.kind).toBe('watch')
    expect(v.probe.errors).toEqual([])
    expect(v.button('Play')).toBeTruthy()
    expect(v.button('Replay')).toBeTruthy()
    for (const gone of ['Next', 'Back', 'Reset']) expect(() => v.button(gone)).toThrow()
    expect(v.probe.controls).toEqual([])
    expect(v.document.querySelectorAll('.lc-seg')).toHaveLength(3)
    // The picture first, then its line, like a subtitle.
    const order = [...v.document.querySelector('main')!.children].map((c) => c.className)
    expect(order.indexOf('lc-stage')).toBeLessThan(order.indexOf('lc-say'))
    expect(v.text()).toContain('A line grows.')
    expect(v.text()).toContain('angle0°')
    expect(lastFrame(v)).toEqual({ step: 0, t: 0 })
  })

  it('starts by itself a moment after it is seen, and plays every scene in turn', () => {
    const clock = handClock()
    const v = openVisual(show, { before: clock.install })
    clock.advance(2000)
    expect(lastFrame(v).t).toBe(0) // not seen yet
    clock.see(true)
    clock.advance(400)
    expect(lastFrame(v).t).toBe(0)
    clock.advance(600)
    expect(v.button('Pause')).toBeTruthy()
    const t = lastFrame(v).t
    expect(t).toBeGreaterThan(0)
    expect(t).toBeLessThan(1)
    clock.advance(1500)
    expect(lastFrame(v).step).toBe(1)
    expect(v.text()).toContain('It turns.')
    const half = Number(
      v.document.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')
    )
    expect(half).toBeGreaterThan(35)
    expect(half).toBeLessThan(65)
    clock.advance(5000)
    expect(lastFrame(v)).toEqual({ step: 2, t: 1 })
    expect(v.text()).toContain('It stops.')
    expect(v.button('Play')).toBeTruthy()
    expect(v.document.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe(
      '100'
    )
    // Every frame of a scene moves forward.
    for (const step of [0, 1, 2]) {
      const ts = frames(v)
        .filter((f) => f.step === step)
        .map((f) => f.t)
      expect(ts, `scene ${step}`).toEqual([...ts].sort((a, b) => a - b))
    }
  })

  it('pauses when the learner says so, and stays paused when it comes back into view', () => {
    const clock = handClock()
    const v = openVisual(show, { before: clock.install })
    clock.see(true)
    clock.advance(800)
    v.button('Pause').click()
    const at = lastFrame(v)
    clock.see(false)
    clock.see(true)
    clock.advance(3000)
    expect(lastFrame(v)).toEqual(at)
    v.button('Play').click()
    clock.advance(200)
    expect(lastFrame(v).t).toBeGreaterThan(at.t)
  })

  it('stops when it goes out of view and carries on when it comes back', () => {
    const clock = handClock()
    const v = openVisual(show, { before: clock.install })
    clock.see(true)
    clock.advance(800)
    clock.see(false)
    const at = lastFrame(v)
    clock.advance(3000)
    expect(lastFrame(v)).toEqual(at)
    clock.see(true)
    clock.advance(700)
    expect(lastFrame(v).t).toBeGreaterThan(at.t)
  })

  it('Replay plays it again from the first scene, and so does Play at the end', () => {
    const clock = handClock()
    const v = openVisual(show, { before: clock.install })
    clock.see(true)
    clock.advance(9000)
    expect(lastFrame(v).step).toBe(2)
    v.button('Play').click()
    expect(lastFrame(v)).toEqual({ step: 0, t: 0 })
    clock.advance(2000)
    v.button('Replay').click()
    expect(lastFrame(v)).toEqual({ step: 0, t: 0 })
    expect(v.text()).toContain('A line grows.')
    clock.advance(300)
    expect(v.button('Pause')).toBeTruthy()
  })

  it('with Reduce Motion shows each scene at its end, still', () => {
    const clock = handClock({ reduce: true })
    const v = openVisual(show, { before: clock.install })
    clock.see(true)
    clock.advance(9000)
    expect(frames(v).every((f) => f.t === 1)).toBe(true)
    expect(new Set(frames(v).map((f) => f.step))).toEqual(new Set([0, 1, 2]))
  })

  it('the hidden check sees each scene as it starts, half way and at its end', () => {
    const clock = handClock()
    const v = openVisual(show, { before: clock.install })
    v.window.log.length = 0
    v.probe.goto(1)
    expect(frames(v)).toEqual([
      { step: 1, t: 0 },
      { step: 1, t: 0.5 },
      { step: 1, t: 1 }
    ])
    // It doesn't start playing under the check.
    clock.see(true)
    clock.advance(2000)
    expect(lastFrame(v)).toEqual({ step: 1, t: 1 })
    v.probe.reset()
    expect(lastFrame(v)).toEqual({ step: 0, t: 0 })
    expect(v.probe.runTests()).toEqual([{ fact: 'the last scene is at 90', ok: true }])
  })

  it('a scene that cannot be drawn stops the show and says so', () => {
    const clock = handClock()
    const v = openVisual(
      `visual({ kind: 'watch', steps: [{ say: 'a', ms: 500 }, { say: 'b', ms: 500 }],
        compute: (p, i) => i,
        draw: (ui, i, p, step, t) => { if (i === 1 && t > 0.5) nope(); ui.text('x', 'at ' + i) } })`,
      { before: clock.install }
    )
    clock.see(true)
    clock.advance(5000)
    expect(v.probe.errors.join()).toContain('nope is not defined')
    expect(v.text()).toContain("This setting can't be shown.")
    expect(v.button('Play')).toBeTruthy()
  })

  it.each([
    [
      'controls',
      "params: { n: { type: 'slider', label: 'n', min: 0, max: 1, value: 0 } }, steps: [{ say: 'a' }]",
      'no controls'
    ],
    [
      'a question',
      "steps: [{ say: 'a' }], ask: [{ question: 'q', pick: { number: true }, answer: () => 1 }]",
      'asks nothing'
    ],
    ['no scenes', '', 'needs steps']
  ])('refuses %s, saying why', (_, extra, why) => {
    const v = openVisual(
      `visual({ kind: 'watch', ${extra ? extra + ',' : ''} compute: () => 1, draw: (ui) => ui.text('t', 'x') })`
    )
    expect(v.probe.ready).toBe(false)
    expect(v.probe.errors.join()).toContain(why)
  })

  it('knows only the two kinds', () => {
    const v = openVisual(
      "visual({ kind: 'movie', compute: () => 1, draw: (ui) => ui.text('t', 'x') })"
    )
    expect(v.probe.errors.join()).toContain('"watch" or left out')
  })
})

describe('a hands-on visual', () => {
  const grouped = `
visual({
  params: {
    speed: { type: 'slider', label: 'Speed', min: 0, max: 5, value: 1 },
    a: { type: 'slider', label: 'a', min: 0, max: 5, value: 1, group: 'Matrix' },
    b: { type: 'slider', label: 'b', min: 0, max: 5, value: 1, group: 'Matrix' },
    show: { type: 'switch', label: 'Show the grid', value: true }
  },
  compute: (p) => p,
  draw: (ui, s, p, step, t) => { log.push(t); ui.text('t', 'a is ' + s.a) },
  readout: (s) => [['a', s.a]]
})`

  it('gathers its controls in one dock, with a group under its name', () => {
    const v = openVisual(grouped)
    const dock = v.document.querySelector('.lc-dock')!
    expect(dock.querySelector('.lc-controls')).not.toBeNull()
    expect(dock.querySelector('.lc-readout')).not.toBeNull()
    const groups = [...dock.querySelectorAll('.lc-group')]
    expect(groups).toHaveLength(2)
    // Controls without a group come first, in the order they were written.
    const labels = (g: Element): string[] =>
      [...g.querySelectorAll('label')].map((l) => l.textContent!)
    expect(labels(groups[0])).toEqual(['Speed', 'Show the grid'])
    expect(labels(groups[1])).toEqual(['a', 'b'])
    expect(groups[1].getAttribute('role')).toBe('group')
    const heading = v.document.getElementById(groups[1].getAttribute('aria-labelledby')!)
    expect(heading!.textContent).toBe('Matrix')
    expect(groups[0].querySelector('.lc-key')).toBeNull()
    // The picture comes before the dock.
    const order = [...v.document.querySelector('main')!.children].map((c) => c.className)
    expect(order.indexOf('lc-stage')).toBeLessThan(order.indexOf('lc-dock'))
  })

  it('is always drawn at the end of its motion', () => {
    const v = openVisual(grouped)
    expect(v.window.log).toEqual([1])
  })

  it('a visual with nothing to set or read has no dock', () => {
    const v = openVisual(
      "visual({ steps: [{ say: 'a' }], compute: () => 1, draw: (ui) => ui.text('t', 'x') })"
    )
    expect(v.document.querySelector('.lc-dock')!.hasAttribute('hidden')).toBe(true)
  })

  it('knows when it has the whole window', () => {
    const full = openVisual(grouped, { url: 'https://visual.test/?full' })
    expect(full.document.documentElement.dataset.frame).toBe('full')
    const card = openVisual(grouped, { url: 'https://visual.test/' })
    expect(card.document.documentElement.dataset.frame).toBeUndefined()
  })
})
