// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { StepSegments } from '../../src/renderer/src/lesson/StepSegments'
import { SandField, type Box } from '../../src/renderer/src/sand/field'

let arcs: Array<[number, number]>
let transforms: number[][]

beforeEach(() => {
  arcs = []
  transforms = []
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  HTMLCanvasElement.prototype.getContext = (() => ({
    setTransform: (...a: number[]) => transforms.push(a),
    clearRect: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    arc: (x: number, y: number) => arcs.push([x, y]),
    fill: () => undefined,
    globalAlpha: 1,
    fillStyle: ''
  })) as unknown as HTMLCanvasElement['getContext']
  // Segments 48 px wide with 4 px gaps, in a 200 x 10 bar.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const segs = [...(this.parentElement?.querySelectorAll('.seg') ?? [])]
    const i = segs.indexOf(this)
    const r = this.classList.contains('seg')
      ? { left: 10 + i * 52, top: 20, width: 48, height: 10 }
      : { left: 10, top: 20, width: 200, height: 10 }
    return {
      ...r,
      x: r.left,
      y: r.top,
      right: r.left + r.width,
      bottom: r.top + r.height,
      toJSON: () => r
    } as DOMRect
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true })
})

describe('StepSegments (motion design 2026-12-03)', () => {
  it('draws one segment per step, with its state, and one canvas of sand', () => {
    const { container } = render(<StepSegments states={['done', 'current', 'todo']} />)
    const segs = [...container.querySelectorAll('.seg')]
    expect(segs.map((s) => s.getAttribute('data-state'))).toEqual(['done', 'current', 'todo'])
    expect(container.querySelectorAll('canvas')).toHaveLength(1)
    // The canvas is not one of the app's tiled sand fills: its grains are drawn live.
    expect(container.querySelector('canvas')!.className).toBe('sand-curve')
    expect(container.querySelector('.segs')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows no sand before there is a plan', () => {
    const { container } = render(<StepSegments states={[]} />)
    expect(container.querySelector('canvas')).toBeNull()
  })

  it('at pixel ratio 2 the canvas has twice the pixels, and grains stay in CSS pixels', () => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })
    const { container } = render(<StepSegments states={['done', 'done', 'current', 'todo']} />)
    const canvas = container.querySelector('canvas')!
    expect(canvas.width).toBe(400)
    expect(canvas.height).toBe(20)
    expect(transforms).toContainEqual([2, 0, 0, 2, 0, 0])
    expect(arcs.length).toBeGreaterThan(0)
    for (const [x, y] of arcs) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(200)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(10)
    }
    // The todo segment (from 156 px) is an empty slot: no sand at all, not even loose grains.
    expect(arcs.filter(([x]) => x > 157)).toHaveLength(0)
    expect(arcs.filter(([x]) => x > 52 && x < 100).length).toBeGreaterThan(0)
  })

  it('a plan of 25 steps still fits', () => {
    const states = Array.from({ length: 25 }, (_, i) =>
      i < 10 ? 'done' : i === 10 ? 'current' : 'todo'
    ) as Array<'done' | 'current' | 'todo'>
    expect(() => render(<StepSegments states={states} />)).not.toThrow()
  })

  it('a resize after steps were done keeps the sand of the steps as they are now', () => {
    let resized: () => void = () => undefined
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resized = cb
        }
        observe = (): void => undefined
        disconnect = (): void => undefined
      }
    )
    const setBoxes = vi.spyOn(SandField.prototype, 'setBoxes')
    const { rerender } = render(<StepSegments states={['current', 'todo', 'todo']} />)
    rerender(<StepSegments states={['done', 'done', 'current']} />)
    resized()
    expect(setBoxes.mock.lastCall?.[0].map((b) => b.fill)).toEqual([1, 1, 0.4])
  })
})

describe('StepSegments as a learning curve cut into steps (new look, batch 5; cut 2026-12-11)', () => {
  const lastBoxes = (states: Array<'done' | 'current' | 'todo'>, rights?: number): Box[] => {
    const setBoxes = vi.spyOn(SandField.prototype, 'setBoxes')
    render(<StepSegments states={states} rights={rights} />)
    return setBoxes.mock.lastCall![0]
  }

  it('each step has one box of sand under the curve, and nothing loose', () => {
    const boxes = lastBoxes(['done', 'current', 'todo'])
    expect(boxes).toHaveLength(3)
    const [done, now, todo] = boxes
    for (const b of boxes) expect(b.top).toBeTypeOf('function')
    expect([done.fill, now.fill, todo.fill]).toEqual([1, 0.4, 0])
    // The boxes keep the gaps between the steps: none reaches into the next.
    expect(done.x + done.w).toBeLessThan(now.x)
    expect(now.x + now.w).toBeLessThan(todo.x)
  })

  it('each step is a slot of its own, its top cut to the curve, so the steps can be told apart', () => {
    const { container } = render(<StepSegments states={['done', 'current', 'todo']} />)
    const slots = [...container.querySelectorAll<HTMLElement>('.seg')].map((s) => s.style.clipPath)
    for (const slot of slots)
      expect(slot).toMatch(/^polygon\(0% [\d.]+%, .*, 100% 100%, 0% 100%\)$/)
    // A slot's top at its left edge, as a percentage of its height: lower (a larger number)
    // for an earlier step, and falling across each slot.
    const tops = slots.map((slot) => [...slot.matchAll(/% ([\d.]+)%/g)].map((m) => Number(m[1])))
    for (const t of tops) expect(t[0]).toBeGreaterThan(t[8])
    expect(tops[0][0]).toBeGreaterThan(tops[1][0])
    expect(tops[1][0]).toBeGreaterThan(tops[2][0])
    // The first slot starts 0.3 of the bar tall, and the last ends nearly full.
    expect(tops[0][0]).toBeCloseTo(70, 0)
    expect(tops[2][8]).toBeLessThan(12)
  })

  it("the curve runs across the whole bar: a later step's sand starts higher", () => {
    const [first, second] = lastBoxes(['done', 'done'])
    // The line falls (the sand rises) from one end of a step to the other, and carries on.
    expect(first.top!(0)).toBeGreaterThan(first.top!(1))
    expect(second.top!(0)).toBeLessThan(first.top!(1) + 0.02)
    expect(second.top!(1)).toBeLessThan(second.top!(0))
  })

  it('a right answer in the step he is on adds sand to it', () => {
    const fill = (rights?: number): number => {
      const now = lastBoxes(['done', 'current', 'todo'], rights)[1]
      cleanup()
      return now.fill
    }
    expect(fill()).toBe(0.4)
    expect(fill(1)).toBeCloseTo(0.56)
    expect(fill(9)).toBeLessThan(1)
  })

  it('a pebble sits on the curve where he is, and moves on when a step is done', () => {
    const { container, rerender } = render(<StepSegments states={['done', 'current', 'todo']} />)
    const here = container.querySelector<HTMLElement>('.seg-here')!
    expect(here.classList.contains('pebble')).toBe(true)
    const at = (): number[] => here.style.translate.split(' ').map(parseFloat)
    // The end of the settled sand: 40% into the second segment (52 px on, 48 wide, 1 px inset).
    const [x1, y1] = at()
    expect(x1).toBeCloseTo(53 + 46 * 0.4, 0)
    rerender(<StepSegments states={['done', 'done', 'current']} />)
    const [x2, y2] = at()
    expect(x2).toBeGreaterThan(x1)
    // Further along the curve is higher up the bar.
    expect(y2).toBeLessThanOrEqual(y1)
    // Every step done: the pebble stops just inside the end of the bar.
    rerender(<StepSegments states={['done', 'done', 'done']} />)
    expect(at()[0]).toBeLessThanOrEqual(200 - 6)
  })

  it('the pointer is felt through whatever lies over the bar in its box', () => {
    // In a lesson the steps' buttons cover the bar; the box they share hears the pointer.
    const frames = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', frames)
    const { container } = render(
      <div className="curve-box">
        <StepSegments states={['done', 'current', 'todo']} />
        <button className="curve-step" />
      </div>
    )
    const asked = frames.mock.calls.length
    // A move over the button asks for a new frame of sand; one outside the box does not.
    fireEvent.pointerMove(document.body, { clientX: 40, clientY: 25 })
    expect(frames.mock.calls.length).toBe(asked)
    fireEvent.pointerMove(container.querySelector('.curve-step')!, { clientX: 40, clientY: 25 })
    expect(frames.mock.calls.length).toBe(asked + 1)
  })

  it('the sand amount he chose in "Your look" thins or thickens the curve', () => {
    const count = (amount: string): number => {
      document.documentElement.style.setProperty('--sand-amount', amount)
      arcs = []
      render(<StepSegments states={['done', 'done', 'done', 'done']} />)
      cleanup()
      return arcs.length
    }
    const normal = count('1')
    expect(count('0.55')).toBeLessThan(normal)
    expect(count('1.7')).toBeGreaterThan(normal)
    document.documentElement.style.removeProperty('--sand-amount')
  })
})

describe('StepSegments on any screen (leftovers 2026-12-03)', () => {
  it("a 0-wide bar draws nothing and doesn't throw", () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      right: 0,
      bottom: 0,
      toJSON: () => ({})
    } as DOMRect)
    expect(() => render(<StepSegments states={['done', 'current']} />)).not.toThrow()
    expect(arcs).toHaveLength(0)
  })

  it('a new pixel ratio resizes the canvas', () => {
    const listeners: Array<() => void> = []
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: (_: string, cb: () => void) => listeners.push(cb),
      removeEventListener: () => undefined
    }))
    const { container } = render(<StepSegments states={['done', 'current']} />)
    const canvas = container.querySelector('canvas')!
    expect(canvas.width).toBe(200)
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })
    for (const l of [...listeners]) l()
    expect(canvas.width).toBe(400)
  })
})

describe('StepSegments: the step being pointed at (2026-12-11)', () => {
  it('lights the slot it is told to, and no other', () => {
    const { container, rerender } = render(
      <StepSegments states={['done', 'current', 'todo']} lit={2} />
    )
    const lit = (): boolean[] =>
      [...container.querySelectorAll('.seg')].map((s) => s.hasAttribute('data-lit'))
    expect(lit()).toEqual([false, false, true])
    rerender(<StepSegments states={['done', 'current', 'todo']} lit={null} />)
    expect(lit()).toEqual([false, false, false])
  })
})
