// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PlotCard } from '../../src/renderer/src/plot/PlotCard'
import { parsePlotSpec, type PlotSpec } from '../../src/core/plot/spec'

afterEach(cleanup)

const spec = (o: Record<string, unknown>): PlotSpec => {
  const r = parsePlotSpec(JSON.stringify(o))
  if (!r.ok) throw new Error(r.reason)
  return r.spec
}
const curves = (c: HTMLElement, i: number): SVGPathElement[] => [
  ...c.querySelectorAll<SVGPathElement>(`path[data-curve="${i}"]`)
]
const xTicks = (c: HTMLElement): number[] =>
  [...c.querySelectorAll('.plot-tick-x')].map((t) => Number(t.textContent!.replace('−', '-')))

describe('PlotCard', () => {
  it('draws each function as its own curve', () => {
    const one = render(<PlotCard spec={spec({ fn: ['x^2'], x: [-5, 5], y: [-1, 10] })} />)
    expect(curves(one.container, 0).length).toBe(1)
    cleanup()
    const three = render(<PlotCard spec={spec({ fn: ['x', 'x^2', '\\sin x'] })} />)
    for (const i of [0, 1, 2]) expect(curves(three.container, i).length).toBeGreaterThan(0)
  })

  it('a slider redraws the curve and the formula', () => {
    const { container } = render(
      <PlotCard
        spec={spec({
          fn: ['a x^2'],
          params: { a: { min: -3, max: 3, value: 1, step: 0.5 } },
          x: [-5, 5],
          y: [-10, 10]
        })}
      />
    )
    const before = curves(container, 0)[0].getAttribute('d')
    const title = container.querySelector('.plot-title')!.textContent
    const slider = screen.getByRole('slider', { name: /a/ })
    fireEvent.change(slider, { target: { value: '2.5' } })
    expect(curves(container, 0)[0].getAttribute('d')).not.toBe(before)
    expect(container.querySelector('.plot-title')!.textContent).not.toBe(title)
    expect(screen.getByText('a = 2.5')).toBeTruthy()
  })

  it('the wheel zooms in, and Reset view goes back', () => {
    const { container } = render(
      <PlotCard spec={spec({ fn: ['x'], x: [-10, 10], y: [-10, 10] })} />
    )
    const span = (): number => {
      const t = xTicks(container)
      return t.at(-1)! - t[0]
    }
    const start = span()
    fireEvent.wheel(container.querySelector('svg')!, { deltaY: -400, clientX: 320, clientY: 200 })
    expect(span()).toBeLessThan(start)
    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }))
    expect(span()).toBe(start)
  })

  it('pointing at the plot reads off the curve there', () => {
    const { container } = render(<PlotCard spec={spec({ fn: ['x^2'], x: [-5, 5], y: [-1, 10] })} />)
    // The plot is 640 px wide when it can't measure itself: 448 px is x = 2.
    fireEvent.pointerMove(container.querySelector('svg')!, { clientX: 448, clientY: 100 })
    expect(container.querySelector('.plot-readout')!.textContent).toBe('(2.00, 4.00)')
  })

  it('marks the points Claude lists, with their labels', () => {
    render(<PlotCard spec={spec({ fn: ['(x-1)^2'], points: [[1, 0, 'vertex']] })} />)
    expect(screen.getByText('vertex')).toBeTruthy()
  })

  it('a curve with nothing to draw leaves an empty plot, never NaN', () => {
    const { container } = render(
      <PlotCard
        spec={spec({
          fn: ['\\sqrt{a-x^2}'],
          params: { a: { min: -2, max: 4, value: -1 } }
        })}
      />
    )
    expect(container.innerHTML).not.toContain('NaN')
    expect(curves(container, 0).length).toBe(0)
  })

  it('keeps tick labels off the edges, where they would be cut in half', () => {
    const { container } = render(<PlotCard spec={spec({ fn: ['x'], x: [-6, 6], y: [-6, 6] })} />)
    const xs = xTicks(container)
    expect(xs).not.toContain(-6)
    expect(xs).not.toContain(6)
    expect(xs).toContain(4)
  })

  it('writes negative slider values with a real minus sign', () => {
    render(
      <PlotCard
        spec={spec({ fn: ['x+k'], params: { k: { min: -4, max: 4, value: -2, step: 1 } } })}
      />
    )
    expect(screen.getByText('k = −2')).toBeTruthy()
  })

  it('the readout writes negative coordinates with a real minus sign', () => {
    const { container } = render(
      <PlotCard spec={spec({ fn: ['x-5'], x: [-5, 5], y: [-10, 10] })} />
    )
    fireEvent.pointerMove(container.querySelector('svg')!, { clientX: 448, clientY: 100 })
    expect(container.querySelector('.plot-readout')!.textContent).toBe('(2.00, −3.00)')
  })

  it('zoomed far in, the tick labels still tell the lines apart', () => {
    const { container } = render(
      <PlotCard spec={spec({ fn: ['x'], x: [1, 1.00001], y: [1, 1.00001] })} />
    )
    const labels = [...container.querySelectorAll('.plot-tick-x')].map((t) => t.textContent)
    expect(labels.length).toBeGreaterThan(2)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('zooming in at a large offset never collapses the view or hangs', () => {
    const { container } = render(
      <PlotCard spec={spec({ fn: ['x'], x: [1000, 1010], y: [1e6, 1e6 + 10] })} />
    )
    const svg = container.querySelector('svg')!
    for (let i = 0; i < 60; i++) fireEvent.wheel(svg, { deltaY: -2000, clientX: 320, clientY: 200 })
    expect(container.innerHTML).not.toContain('NaN')
    expect(container.innerHTML).not.toContain('Infinity')
  })
})
