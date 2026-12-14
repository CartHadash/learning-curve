// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import type { JSX } from 'react'
import { GraphMap } from '../../src/renderer/src/graph/GraphMap'
import type { GraphMapData } from '../../src/shared/ipc'

// The sand has its own tests; here it only records the ripples it is handed.
const seen = vi.hoisted(() => ({ ripples: 0 }))
vi.mock('../../src/renderer/src/graph/SandBackdrop', () => ({
  SandBackdrop: (p: { ripples: unknown[] }): JSX.Element => {
    seen.ripples = Math.max(seen.ripples, p.ripples.length)
    return <div />
  }
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  seen.ripples = 0
})

// Made-up data: three ideas learned since he last opened the graph.
const map = (fresh: boolean): GraphMapData => ({
  ideas: [1, 2, 3].map((id) => ({
    id,
    text: `Idea ${id}`,
    group: 'session:a',
    sources: [],
    subjectId: 'physics-sl',
    fresh
  })),
  links: [],
  groups: [{ key: 'session:a', label: 'Momentum', count: 3 }],
  total: 3,
  subjects: [{ id: 'physics-sl', name: 'Physics SL', colour: '#F87171', count: 3 }]
})

describe('GraphMap: the splash for new ideas', () => {
  it('finishes, even when the map reloads (and no longer marks them new) part-way through', () => {
    vi.useFakeTimers()
    const props = { selected: null, highlight: new Set<number>(), onSelect: vi.fn() }
    const { rerender } = render(<GraphMap data={map(true)} {...props} />)
    act(() => vi.advanceTimersByTime(320))
    expect(seen.ripples).toBe(1)
    // The reload: the graph has been marked seen, so nothing is new any more.
    rerender(<GraphMap data={map(false)} {...props} />)
    act(() => vi.advanceTimersByTime(1000))
    expect(seen.ripples).toBe(3)
  })
})
