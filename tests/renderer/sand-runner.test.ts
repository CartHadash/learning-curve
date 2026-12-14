// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SandField } from '../../src/renderer/src/sand/field'
import { startSand, watchPixelRatio } from '../../src/renderer/src/sand/runner'

let frames: FrameRequestCallback[]
let draws: number
/** Whole pictures: each starts by clearing the canvas once. */
let clears: number
let reduced: boolean
let transforms: number[][]

const fakeContext = (): CanvasRenderingContext2D =>
  ({
    setTransform: (...a: number[]) => transforms.push(a),
    clearRect: vi.fn(() => clears++),
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(() => draws++),
    globalAlpha: 1,
    fillStyle: ''
  }) as unknown as CanvasRenderingContext2D

const canvas = (): HTMLCanvasElement => {
  const c = document.createElement('canvas')
  c.width = 200
  c.height = 20
  c.getContext = (() => fakeContext()) as unknown as HTMLCanvasElement['getContext']
  document.body.appendChild(c)
  return c
}
const field = (fill = 1): SandField =>
  new SandField({
    boxes: [{ x: 0, y: 0, w: 100, h: 10, fill }],
    density: 0.1,
    seed: 1,
    maxGrains: 300
  })
/** Runs the frames queued so far (and any they queue), up to a limit. */
const flush = (limit = 400): void => {
  let t = 0
  for (let n = 0; n < limit && frames.length; n++) frames.shift()!((t += 16.7))
}

beforeEach(() => {
  frames = []
  draws = 0
  clears = 0
  transforms = []
  reduced = false
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce') }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
  Object.defineProperty(document, 'hidden', { value: false, configurable: true })
})

describe('startSand (motion design 2026-12-03)', () => {
  it('with Reduce Motion on, draws once and never schedules a frame', () => {
    reduced = true
    const c = canvas()
    startSand(c, field(), { colour: () => '#888' })
    expect(draws).toBeGreaterThan(0)
    expect(frames).toHaveLength(0)
    expect(c.dataset.awake).toBe('false')
  })

  it('stops drawing once the sand rests, and says so', () => {
    const c = canvas()
    startSand(c, field(), { colour: () => '#888' })
    flush()
    expect(frames).toHaveLength(0)
    expect(c.dataset.awake).toBe('false')
    expect(draws).toBeGreaterThan(0)
  })

  it('wakes when the sand has somewhere to go', () => {
    const c = canvas()
    const f = field(0.4)
    const sand = startSand(c, f, { colour: () => '#888' })
    flush()
    f.setBoxes([{ x: 0, y: 0, w: 100, h: 10, fill: 1 }])
    sand.wake()
    expect(frames.length).toBeGreaterThan(0)
    expect(c.dataset.awake).toBe('true')
    flush()
    expect(c.dataset.awake).toBe('false')
  })

  it('schedules nothing while the window is hidden', () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    const c = canvas()
    const f = field(0.4)
    const sand = startSand(c, f, { colour: () => '#888' })
    f.setBoxes([{ x: 0, y: 0, w: 100, h: 10, fill: 1 }])
    sand.wake()
    expect(frames).toHaveLength(0)
  })

  it('after stop, wake does nothing', () => {
    const c = canvas()
    const f = field(0.4)
    const sand = startSand(c, f, { colour: () => '#888' })
    flush()
    sand.stop()
    f.setBoxes([{ x: 0, y: 0, w: 100, h: 10, fill: 1 }])
    sand.wake()
    expect(frames).toHaveLength(0)
  })
})

describe('sand on any screen (leftovers 2026-12-03)', () => {
  it("draws at the canvas's own scale", () => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true })
    const c = canvas()
    c.width = 400
    Object.defineProperty(c, 'clientWidth', { value: 200, configurable: true })
    startSand(c, field(), { colour: () => '#888' })
    expect(transforms).toContainEqual([2, 0, 0, 2, 0, 0])
  })

  it('watchPixelRatio calls back when the resolution query changes, and again after', () => {
    const queries: string[] = []
    const listeners: Array<() => void> = []
    vi.stubGlobal('matchMedia', (q: string) => {
      queries.push(q)
      return {
        matches: false,
        addEventListener: (_: string, cb: () => void) => listeners.push(cb),
        removeEventListener: () => undefined
      }
    })
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true })
    const changed = vi.fn()
    const stop = watchPixelRatio(changed)
    expect(queries).toEqual(['(resolution: 1dppx)'])
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })
    listeners.at(-1)!()
    expect(changed).toHaveBeenCalledTimes(1)
    expect(queries.at(-1)).toBe('(resolution: 2dppx)')
    listeners.at(-1)!()
    expect(changed).toHaveBeenCalledTimes(2)
    stop()
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true })
  })

  it('an off-screen canvas stops drawing until it is back', () => {
    let report: (on: boolean) => void = () => undefined
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) {
          report = (on) => cb([{ isIntersecting: on }])
        }
        observe = (): void => undefined
        disconnect = (): void => undefined
      }
    )
    const c = canvas()
    const f = field(0.4)
    const sand = startSand(c, f, { colour: () => '#888' })
    flush()
    report(false)
    f.setBoxes([{ x: 0, y: 0, w: 100, h: 10, fill: 1 }])
    sand.wake()
    expect(frames).toHaveLength(0)
    report(true)
    expect(frames.length).toBeGreaterThan(0)
  })
})

describe('startSand on the graph (living graph design 2026-12-04)', () => {
  const big = (): SandField =>
    new SandField({
      boxes: [{ x: 0, y: 0, w: 200, h: 200, fill: 1 }],
      density: 0.01,
      seed: 2,
      maxGrains: 1000
    })

  it('draws a drifting field at most 20 times a second', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => cb(performance.now()), 16)
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const c = canvas()
    const f = big()
    f.drift(true)
    const sand = startSand(c, f, { colour: () => '#888', fps: 20 })
    vi.advanceTimersByTime(3000)
    clears = 0
    vi.advanceTimersByTime(1000)
    expect(clears).toBeGreaterThan(10)
    expect(clears).toBeLessThanOrEqual(21)
    // It keeps going: the drift never rests.
    expect(c.dataset.awake).toBe('true')
    sand.stop()
    vi.useRealTimers()
  })

  it('sleeps while the window is not in front, even drifting', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const c = canvas()
    const f = big()
    f.drift(true)
    startSand(c, f, { colour: () => '#888', fps: 20 })
    flush(60)
    expect(frames).toHaveLength(0)
  })

  it('sleeps while the window is not in front, even with the mouse resting on the sand', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const c = canvas()
    const f = big()
    f.drift(true)
    startSand(c, f, { colour: () => '#888', fps: 20, pointerTarget: c })
    // Right by a grain, so it is held away from home.
    const g = f.grains()[40]
    c.dispatchEvent(new MouseEvent('pointermove', { clientX: g.x + 2, clientY: g.y }))
    flush(60)
    expect(frames).toHaveLength(0)
    expect(c.dataset.awake).toBe('false')
  })

  it('forgets the mouse when the window loses focus', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const c = canvas()
    const f = big()
    const step = vi.spyOn(f, 'step')
    startSand(c, f, { colour: () => '#888', pointerTarget: c })
    c.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }))
    flush(5)
    window.dispatchEvent(new Event('blur'))
    step.mockClear()
    // Earlier tests' runners hear the blur too, so let their frames run as well.
    flush(200)
    expect(step).toHaveBeenCalled()
    expect(step.mock.calls.every(([, p]) => p === null)).toBe(true)
  })

  it('while only drifting, sleeps between pictures instead of waking every frame', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    let wakes = 0
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => {
        wakes++
        cb(performance.now())
      }, 16)
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const c = canvas()
    const f = big()
    f.drift(true)
    const calm = vi.spyOn(f, 'calm')
    const sand = startSand(c, f, { colour: () => '#888', fps: 10 })
    vi.advanceTimersByTime(4000)
    wakes = 0
    clears = 0
    calm.mockClear()
    vi.advanceTimersByTime(1000)
    expect(clears).toBeGreaterThan(5)
    expect(clears).toBeLessThanOrEqual(11)
    // About one wake and one look at the grains per picture, not sixty.
    expect(wakes).toBeLessThanOrEqual(13)
    expect(calm.mock.calls.length).toBeLessThanOrEqual(13)
    sand.stop()
    vi.useRealTimers()
  })

  it('draws the grains of a ring darker than loose sand, so the ring can be seen', () => {
    const f = new SandField({
      boxes: [{ x: 0, y: 0, w: 400, h: 400, fill: 1 }],
      density: 0.001,
      seed: 3,
      maxGrains: 5000
    })
    f.setAnchors([{ x: 200, y: 200, kind: 'gather' }])
    for (let t = 0; t < 180; t++) f.step(1 / 60, null)
    const seen: Array<{ x: number; y: number; alpha: number }> = []
    const ctx = fakeContext() as unknown as { globalAlpha: number; arc: unknown }
    ctx.arc = (x: number, y: number) => seen.push({ x, y, alpha: ctx.globalAlpha })
    const c = document.createElement('canvas')
    c.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext']
    document.body.appendChild(c)
    startSand(c, f, { colour: () => '#888', opacity: 0.1 }).stop()
    const ring = seen.filter((s) => Math.hypot(s.x - 200, s.y - 200) < 30)
    const loose = seen.filter((s) => Math.hypot(s.x - 200, s.y - 200) > 120)
    expect(ring.length).toBeGreaterThan(10)
    expect(loose.length).toBeGreaterThan(10)
    expect(Math.min(...ring.map((s) => s.alpha))).toBeGreaterThan(
      Math.max(...loose.map((s) => s.alpha)) * 1.5
    )
  })

  it("draws a plain idea's ring between loose sand and a strong idea's ring (2026-12-06)", () => {
    const f = new SandField({
      boxes: [{ x: 0, y: 0, w: 400, h: 400, fill: 1 }],
      density: 0.001,
      seed: 3,
      maxGrains: 5000
    })
    f.setAnchors([
      { x: 100, y: 200, kind: 'gather' },
      { x: 300, y: 200, kind: 'settle' }
    ])
    for (let t = 0; t < 180; t++) f.step(1 / 60, null)
    const seen: Array<{ x: number; y: number; alpha: number }> = []
    const ctx = fakeContext() as unknown as { globalAlpha: number; arc: unknown }
    ctx.arc = (x: number, y: number) => seen.push({ x, y, alpha: ctx.globalAlpha })
    const c = document.createElement('canvas')
    c.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext']
    document.body.appendChild(c)
    startSand(c, f, { colour: () => '#888', opacity: 0.1 }).stop()
    const alphaNear = (x: number): number =>
      Math.min(...seen.filter((s) => Math.hypot(s.x - x, s.y - 200) < 26).map((s) => s.alpha))
    const loose = Math.max(...seen.filter((s) => s.y < 60 || s.y > 340).map((s) => s.alpha))
    expect(alphaNear(300)).toBeGreaterThan(loose)
    expect(alphaNear(300)).toBeLessThan(alphaNear(100))
  })

  it('keeps a grain the same size on screen at any zoom', () => {
    const drawn = (k: number): { r: number; scale: number } => {
      const radii: number[] = []
      let scale = 1
      const c = document.createElement('canvas')
      c.getContext = (() =>
        ({
          ...fakeContext(),
          setTransform: (a: number) => (scale = a),
          arc: (_x: number, _y: number, r: number) => radii.push(r * scale)
        }) as unknown as CanvasRenderingContext2D) as unknown as HTMLCanvasElement['getContext']
      document.body.appendChild(c)
      const sand = startSand(c, big(), {
        colour: () => '#888',
        transform: () => ({ x: 0, y: 0, k })
      })
      sand.stop()
      return { r: radii[0], scale }
    }
    // The map is drawn at its zoom, and the grains stay the same size on screen.
    expect(drawn(3).scale / drawn(0.2).scale).toBeCloseTo(15, 6)
    expect(drawn(0.2).r).toBeCloseTo(drawn(3).r, 6)
  })
})
