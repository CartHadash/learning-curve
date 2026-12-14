import { describe, expect, it } from 'vitest'
import {
  MAX_K,
  MIN_K,
  fitView,
  ideaLabel,
  labelFade,
  labelsUntilFor,
  labelText,
  nearestInDirection,
  placeLabels,
  wrapLabel,
  zoomAt,
  type View
} from '../../src/renderer/src/graph/viewport'

const toScreen = (v: View, p: { x: number; y: number }): { x: number; y: number } => ({
  x: p.x * v.k + v.x,
  y: p.y * v.k + v.y
})

describe('graph viewport', () => {
  it('zoomAt keeps the point under the pointer still', () => {
    const v: View = { x: 10, y: 20, k: 1 }
    expect(toScreen(v, { x: 100, y: 100 })).toEqual({ x: 110, y: 120 })
    const z = zoomAt(v, 2, { x: 110, y: 120 })
    expect(z.k).toBe(2)
    expect(toScreen(z, { x: 100, y: 100 })).toEqual({ x: 110, y: 120 })
  })

  it('zoom is clamped', () => {
    expect(zoomAt({ x: 0, y: 0, k: 1 }, 100, { x: 0, y: 0 }).k).toBe(MAX_K)
    expect(zoomAt({ x: 0, y: 0, k: 1 }, 0.001, { x: 0, y: 0 }).k).toBe(MIN_K)
    expect(MIN_K).toBe(0.2)
    expect(MAX_K).toBe(4)
  })

  it('fitView centres and scales to the points', () => {
    const v = fitView(
      [
        { x: 0, y: 0 },
        { x: 200, y: 100 }
      ],
      { w: 840, h: 480 },
      40
    )
    expect(v.k).toBe(1.5)
    expect(toScreen(v, { x: 100, y: 50 })).toEqual({ x: 420, y: 240 })
    const wide = fitView(
      [
        { x: 0, y: 0 },
        { x: 7600, y: 100 }
      ],
      { w: 840, h: 480 },
      40
    )
    expect(wide.k).toBeCloseTo(0.1) // (840 - 80) / 7600: fits, even below the wheel's smallest zoom
    expect(fitView([], { w: 840, h: 480 }).k).toBe(1)
  })

  it('fitView centres the dots together with the label right of the rightmost one', () => {
    const v = fitView(
      [
        { x: 0, y: 0 },
        { x: 200, y: 100 }
      ],
      { w: 840, h: 480 },
      40,
      120
    )
    const left = toScreen(v, { x: 0, y: 0 }).x
    const end = toScreen(v, { x: 200, y: 0 }).x + 120
    expect((left + end) / 2).toBeCloseTo(420)
  })

  it('placeLabels keeps the more important of two clashing labels', () => {
    const placed = placeLabels(
      [
        { id: 1, x: 100, y: 100, w: 120, priority: 1 },
        { id: 2, x: 110, y: 104, w: 120, priority: 5 },
        { id: 3, x: 100, y: 200, w: 120, priority: 1 }
      ],
      { w: 800, h: 500 }
    )
    expect([...placed.keys()].sort()).toEqual([2, 3])
  })

  it('placeLabels puts a label left of its dot near the right edge, or drops it', () => {
    const placed = placeLabels(
      [
        { id: 1, x: 760, y: 100, w: 120, priority: 1 },
        { id: 2, x: 60, y: 300, w: 2000, priority: 1 }
      ],
      { w: 800, h: 500 }
    )
    expect(placed.get(1)).toBe('left')
    expect(placed.has(2)).toBe(false)
  })

  it('placeLabels keeps labels off other dots', () => {
    const placed = placeLabels(
      [{ id: 1, x: 300, y: 100, w: 120, priority: 1 }],
      { w: 800, h: 500 },
      [
        { x: 300, y: 100 },
        { x: 360, y: 100 }
      ]
    )
    expect(placed.get(1)).toBe('left')
  })

  it('placeLabels still labels the ideas he is looking at, even across dots', () => {
    const dots = [300, 340, 380, 260, 220].map((x) => ({ x, y: 100 }))
    const placed = placeLabels(
      [{ id: 1, x: 300, y: 100, w: 120, priority: 1000, force: true }],
      { w: 800, h: 500 },
      dots
    )
    expect(placed.get(1)).toBe('right')
  })

  it('labelText turns common LaTeX into readable symbols', () => {
    expect(labelText('$P(A\\mid B)=P(A\\cap B)/P(B)$')).toBe('P(A|B)=P(A∩B)/P(B)')
    expect(labelText('Distance is $|\\vec{AP}\\cdot\\mathbf{n}|/|\\mathbf n|$')).toBe(
      'Distance is |AP·n|/|n|'
    )
    expect(labelText("$f''(x)\\le 0$ and $\\theta\\to\\infty$")).toBe("f''(x)≤0 and θ→∞")
  })

  it('labelText writes a column vector or matrix as a bracketed list', () => {
    expect(labelText('The magnitude of $\\begin{pmatrix}3\\\\-4\\\\12\\end{pmatrix}$ is 13')).toBe(
      'The magnitude of (3, -4, 12) is 13'
    )
    expect(labelText('$\\begin{bmatrix}1 & 2\\\\3 & 4\\end{bmatrix}$')).toBe('[1, 2; 3, 4]')
  })

  it('placeLabels keeps labels out of reserved areas such as the legend', () => {
    const placed = placeLabels(
      [{ id: 1, x: 100, y: 30, w: 120, priority: 1 }],
      { w: 800, h: 500 },
      [],
      [[0, 0, 800, 50]]
    )
    expect(placed.has(1)).toBe(false)
  })

  it('nearestInDirection picks the closest dot that way, preferring ones in line', () => {
    const pts = [
      { id: 2, x: 200, y: 100 },
      { id: 3, x: 150, y: 190 },
      { id: 4, x: 50, y: 100 },
      { id: 5, x: 100, y: 300 }
    ]
    const from = { x: 100, y: 100 }
    expect(nearestInDirection(from, pts, 'right')).toBe(2)
    expect(nearestInDirection(from, pts, 'left')).toBe(4)
    expect(nearestInDirection(from, pts, 'down')).toBe(3)
    expect(nearestInDirection(from, pts, 'up')).toBeNull()
  })

  it('Fit shows every dot, even with hundreds of ideas in a small window', () => {
    const pts = Array.from({ length: 400 }, (_, i) => ({
      x: (i % 20) * 150,
      y: Math.floor(i / 20) * 150
    }))
    const size = { w: 600, h: 400 }
    const v = fitView(pts, size, 64)
    for (const p of pts) {
      const sx = p.x * v.k + v.x
      const sy = p.y * v.k + v.y
      expect(sx).toBeGreaterThanOrEqual(0)
      expect(sx).toBeLessThanOrEqual(size.w)
      expect(sy).toBeGreaterThanOrEqual(0)
      expect(sy).toBeLessThanOrEqual(size.h)
    }
  })
})

describe('ideaLabel', () => {
  it('is the name when there is one, else the statement cut at 42 characters', () => {
    expect(ideaLabel({ name: 'Views vs copies', text: 'Basic slices share memory' })).toBe(
      'Views vs copies'
    )
    expect(ideaLabel({ name: null, text: 'Short claim' })).toBe('Short claim')
    const cut = ideaLabel({ text: 'Basic slicing (including strides) returns a view of the array' })
    expect(cut.endsWith('…')).toBe(true)
    expect(cut.length).toBeLessThanOrEqual(42)
  })
})

describe('wrapLabel', () => {
  it('breaks at spaces', () => {
    expect(wrapLabel('Memory hierarchy', 12)).toEqual(['Memory', 'hierarchy'])
  })

  it('splits a word longer than a line, never with an ellipsis', () => {
    const lines = wrapLabel('Electroencephalography', 10)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.slice(0, -1).every((l) => l.length <= 10)).toBe(true)
    expect(lines.join('')).toBe('Electroencephalography')
    expect(lines.some((l) => l.includes('…'))).toBe(false)
  })

  it('the last line takes the rest when there are more lines than allowed', () => {
    const lines = wrapLabel('a b c d e f g h', 1, 3)
    expect(lines).toHaveLength(3)
    expect(lines.join(' ')).toBe('a b c d e f g h')
  })
})

describe('labelFade', () => {
  it('idea names at full strength when zoomed in, area names when zoomed out', () => {
    expect(labelFade(1, 0.5)).toEqual({ ideas: 1, areas: 0 })
    expect(labelFade(0.3, 0.5)).toEqual({ ideas: 0, areas: 1 })
    const mid = labelFade(0.5, 0.5)
    expect(mid.ideas).toBeGreaterThan(0)
    expect(mid.ideas).toBeLessThan(1)
    expect(mid.areas).toBeCloseTo(1 - mid.ideas)
  })
})

describe('labelsUntilFor', () => {
  it('the untouched default follows the zoom the graph opens at', () => {
    expect(labelsUntilFor(0.5, 0.3)).toBeCloseTo(0.24)
    expect(labelsUntilFor(0.5, 1)).toBe(0.5)
  })

  it('a value he set is used as it is', () => {
    expect(labelsUntilFor(1.5, 0.3)).toBe(1.5)
  })
})
