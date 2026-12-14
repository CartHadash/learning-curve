// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

const wake = vi.fn()
vi.mock('../../src/renderer/src/sand/runner', () => ({
  startSand: () => ({ wake, stop: () => undefined }),
  watchPixelRatio: () => () => undefined
}))

import { SandBackdrop } from '../../src/renderer/src/graph/SandBackdrop'
import { StepSegments } from '../../src/renderer/src/lesson/StepSegments'

let schemeChanged: Array<() => void>

beforeEach(() => {
  wake.mockClear()
  schemeChanged = []
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: false,
    addEventListener: (_: string, cb: () => void) => {
      if (q.includes('color-scheme')) schemeChanged.push(cb)
    },
    removeEventListener: (_: string, cb: () => void) => {
      schemeChanged = schemeChanged.filter((x) => x !== cb)
    }
  }))
  HTMLCanvasElement.prototype.getContext = (() => ({
    setTransform: () => undefined,
    clearRect: () => undefined
  })) as unknown as HTMLCanvasElement['getContext']
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('a new colour scheme wakes a sleeping sand field', () => {
  it('on the graph', () => {
    render(
      <div className="graph-map-canvas">
        <SandBackdrop
          view={{ x: 0, y: 0, k: 1 }}
          extent={{ x0: 0, y0: 0, x1: 640, y1: 320 }}
          anchors={[]}
          ripples={[]}
        />
      </div>
    )
    expect(schemeChanged).toHaveLength(1)
    wake.mockClear()
    for (const cb of [...schemeChanged]) cb()
    expect(wake).toHaveBeenCalledTimes(1)
  })

  it('on the lesson bar, and stops listening when it leaves', () => {
    const { unmount } = render(<StepSegments states={['done', 'todo']} />)
    expect(schemeChanged).toHaveLength(1)
    wake.mockClear()
    for (const cb of [...schemeChanged]) cb()
    expect(wake).toHaveBeenCalledTimes(1)
    unmount()
    expect(schemeChanged).toHaveLength(0)
  })
})
