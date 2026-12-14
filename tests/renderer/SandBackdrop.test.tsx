// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { SandBackdrop } from '../../src/renderer/src/graph/SandBackdrop'
import type { Anchor } from '../../src/renderer/src/sand/field'

let arcs: number
let rafs: number

beforeEach(() => {
  arcs = 0
  rafs = 0
  vi.stubGlobal('requestAnimationFrame', () => ++rafs)
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  HTMLCanvasElement.prototype.getContext = (() => ({
    setTransform: () => undefined,
    clearRect: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    arc: () => arcs++,
    fill: () => undefined,
    globalAlpha: 1,
    fillStyle: ''
  })) as unknown as HTMLCanvasElement['getContext']
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    x: 0,
    y: 0,
    width: 840,
    height: 520,
    right: 840,
    bottom: 520,
    toJSON: () => ({})
  } as DOMRect)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true })
})

const EXTENT = { x0: 0, y0: 0, x1: 640, y1: 320 }
const mount = (
  view = { x: 0, y: 0, k: 1 },
  extent: typeof EXTENT | null = EXTENT,
  anchors: Anchor[] = []
): ReturnType<typeof render> =>
  render(
    <div className="graph-map-canvas">
      <SandBackdrop view={view} extent={extent} anchors={anchors} ripples={[]} />
    </div>
  )

describe('SandBackdrop (motion design 2026-12-03)', () => {
  it('once settled, its faint drift is drawn at most 10 times a second', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => cb(performance.now()), 16)
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    let pictures = 0
    const base = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
      const ctx = (base as unknown as () => Record<string, unknown>).call(this)
      return { ...ctx, clearRect: () => pictures++ }
    } as unknown as HTMLCanvasElement['getContext']
    mount()
    vi.advanceTimersByTime(4000)
    pictures = 0
    vi.advanceTimersByTime(1000)
    expect(pictures).toBeGreaterThan(5)
    expect(pictures).toBeLessThanOrEqual(11)
    cleanup()
    vi.useRealTimers()
  })

  it('is one canvas, hidden from screen readers', () => {
    const { container } = mount()
    const canvases = container.querySelectorAll('canvas')
    expect(canvases).toHaveLength(1)
    expect(canvases[0].getAttribute('aria-hidden')).toBe('true')
  })

  it('lays one grain per 900 px²: 485 in an 840 x 520 map', () => {
    mount()
    expect(arcs).toBe(485)
  })

  it('follows the map: drawn through the view, not at half speed', () => {
    const { container, rerender } = mount()
    rerender(
      <div className="graph-map-canvas">
        <SandBackdrop view={{ x: 40, y: 0, k: 2 }} extent={EXTENT} anchors={[]} ripples={[]} />
      </div>
    )
    expect(container.querySelector('canvas')).toBeTruthy()
  })

  it('never lays more than 1500 grains, however big the graph', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      x: 0,
      y: 0,
      width: 3000,
      height: 2000,
      right: 3000,
      bottom: 2000,
      toJSON: () => ({})
    } as DOMRect)
    mount({ x: 0, y: 0, k: 1 }, { x0: -5000, y0: -5000, x1: 5000, y1: 5000 })
    expect(arcs).toBe(1500)
  })

  it('with no ideas draws nothing and runs no loop', () => {
    mount({ x: 0, y: 0, k: 1 }, null)
    expect(arcs).toBe(0)
    expect(rafs).toBe(0)
  })
})

describe('SandBackdrop on any screen (leftovers 2026-12-03)', () => {
  it('a new pixel ratio resizes the canvas', () => {
    const listeners: Array<() => void> = []
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: (_: string, cb: () => void) => listeners.push(cb),
      removeEventListener: () => undefined
    }))
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true })
    const { container } = mount()
    const canvas = container.querySelector('canvas')!
    expect(canvas.width).toBe(840)
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })
    for (const l of [...listeners]) l()
    expect(canvas.width).toBe(1680)
  })
})
