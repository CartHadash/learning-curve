// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { GraphMap } from '../../src/renderer/src/graph/GraphMap'
import type { GraphMapData } from '../../src/shared/ipc'
import type { JSX } from 'react'
import { DEFAULT_VIEW } from '../../src/core/graph/view-settings'
import { subjectAnchors } from '../../src/core/graph/subjects'

const layoutSpy = vi.hoisted(() => vi.fn())
const settleSpy = vi.hoisted(() => vi.fn())
vi.mock('../../src/renderer/src/graph/forceLayout', async (orig) => {
  const m = await orig<typeof import('../../src/renderer/src/graph/forceLayout')>()
  layoutSpy.mockImplementation(m.layoutGraph)
  settleSpy.mockImplementation(m.settleFrames)
  return { ...m, layoutGraph: layoutSpy, settleFrames: settleSpy }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete (window as unknown as { lc?: unknown }).lc
})

const data = (
  links = [
    { source: 1, target: 3 },
    { source: 2, target: 3 }
  ]
): GraphMapData => ({
  ideas: [
    {
      id: 1,
      text: 'A plane is fixed by a point and a normal',
      group: 'session:a',
      sources: [],
      subjectId: 'math-aa-hl'
    },
    {
      id: 2,
      text: 'A line is fixed by a point and a direction',
      group: 'session:b',
      sources: [],
      subjectId: 'math-aa-hl'
    },
    {
      id: 3,
      text: 'A line meets a plane where its point fits',
      group: 'session:a',
      sources: [],
      subjectId: 'math-aa-hl'
    },
    {
      id: 4,
      text: 'Momentum is mass times velocity',
      group: 'session:c',
      sources: [],
      subjectId: 'physics-sl'
    }
  ],
  links,
  groups: [
    { key: 'session:a', label: 'Planes', count: 2 },
    { key: 'session:b', label: 'Lines', count: 1 },
    { key: 'session:c', label: 'Momentum', count: 1 }
  ],
  total: 4,
  subjects: [
    {
      id: 'math-aa-hl',
      name: 'Mathematics: analysis and approaches HL',
      colour: '#A78BFA',
      count: 3
    },
    { id: 'physics-sl', name: 'Physics SL', colour: '#F87171', count: 1 }
  ]
})

const dot = (name: RegExp): HTMLElement => screen.getByRole('button', { name })

describe('GraphMap', () => {
  it('draws a dot per idea and an arrow per link, and selecting fades the rest', () => {
    const { container, rerender } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    expect(container.querySelectorAll('[data-idea]')).toHaveLength(4)
    const lines = container.querySelectorAll('line[marker-end]')
    expect(lines).toHaveLength(2)
    rerender(<GraphMap data={data()} selected={3} highlight={new Set()} onSelect={vi.fn()} />)
    expect(dot(/meets a plane/).getAttribute('data-state')).toBe('selected')
    expect(dot(/plane is fixed/).getAttribute('data-state')).toBe('near')
    expect(dot(/line is fixed/).getAttribute('data-state')).toBe('near')
    expect(dot(/Momentum/).getAttribute('data-state')).toBe('faded')
  })

  it('a chain with several premises meets at a point, and one arrow leaves it', () => {
    const d = data([
      { source: 1, target: 3 },
      { source: 2, target: 3 },
      { source: 1, target: 4 }
    ])
    d.chains = [{ id: 1, premises: [1, 2], conclusion: 3 }]
    const { container } = render(
      <GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    expect(container.querySelectorAll('.graph-meet')).toHaveLength(1)
    const premiseLines = container.querySelectorAll('line.graph-link-premise')
    expect(premiseLines).toHaveLength(2)
    for (const l of premiseLines) expect(l.getAttribute('marker-end')).toBeNull()
    // One arrow from the point to the conclusion, and the plain 1 -> 4 link.
    expect(container.querySelectorAll('line[marker-end]')).toHaveLength(2)
  })

  it('a chain with an idea that is not drawn is left out', () => {
    const d = data([
      { source: 1, target: 3 },
      { source: 2, target: 3 }
    ])
    d.chains = [{ id: 1, premises: [1, 99], conclusion: 3 }]
    const { container } = render(
      <GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    expect(container.querySelectorAll('.graph-meet')).toHaveLength(0)
    expect(container.querySelectorAll('line[marker-end]')).toHaveLength(2)
  })

  it('search hits stand out and the rest fade', () => {
    render(<GraphMap data={data()} selected={null} highlight={new Set([4])} onSelect={vi.fn()} />)
    expect(dot(/Momentum/).getAttribute('data-state')).toBe('hit')
    expect(dot(/plane is fixed/).getAttribute('data-state')).toBe('faded')
  })

  it('a dot opens with a click or Enter', () => {
    const onSelect = vi.fn()
    render(<GraphMap data={data()} selected={null} highlight={new Set()} onSelect={onSelect} />)
    fireEvent.click(dot(/plane is fixed/))
    fireEvent.keyDown(dot(/Momentum/), { key: 'Enter' })
    expect(onSelect.mock.calls).toEqual([[1], [4]])
  })

  it('links to ideas not in the data are skipped', () => {
    const { container } = render(
      <GraphMap
        data={data([{ source: 1, target: 99 }])}
        selected={null}
        highlight={new Set()}
        onSelect={vi.fn()}
      />
    )
    expect(container.querySelectorAll('line')).toHaveLength(0)
  })

  it('draws a soft glow and the full name for each subject, and dots in its colour', () => {
    const { container } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const glows = [...container.querySelectorAll('.graph-glow')].map((g) =>
      g.getAttribute('data-subject')
    )
    expect(glows).toEqual(['math-aa-hl', 'physics-sl'])
    expect(screen.getByText('Mathematics: analysis and approaches HL')).toBeTruthy()
    expect(screen.getByText('Physics SL')).toBeTruthy()
    const colour = (name: RegExp): string =>
      // The pebble carries the colour for all of its shapes (new look, batch 6).
      (dot(name).querySelector('.graph-pebble') as SVGGElement).style.getPropertyValue('--dot')
    expect(colour(/Momentum/)).toMatch(/248, 113, 113|#F87171/i)
    expect(screen.queryByRole('list', { name: 'Where ideas came from' })).toBeNull()
    for (const name of [/zoom in/i, /zoom out/i, /^fit$/i])
      expect(screen.queryByRole('button', { name })).toBeNull()
  })

  it('ideas with no subject gather in Other', () => {
    const d = data()
    d.ideas[3] = { ...d.ideas[3], subjectId: null }
    d.subjects = [
      {
        id: 'math-aa-hl',
        name: 'Mathematics: analysis and approaches HL',
        colour: '#A78BFA',
        count: 3
      },
      { id: '', name: 'Other', colour: '', count: 1 }
    ]
    const { container } = render(
      <GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    expect(container.querySelector('.graph-glow[data-subject=""]')).toBeTruthy()
    expect(screen.getByText('Other')).toBeTruthy()
  })

  it('pointing at an idea lights it and its neighbours; a selection wins', () => {
    const { rerender } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    fireEvent.mouseEnter(dot(/meets a plane/))
    expect(dot(/meets a plane/).getAttribute('data-state')).toBe('hovered')
    expect(dot(/plane is fixed/).getAttribute('data-state')).toBe('near')
    expect(dot(/Momentum/).getAttribute('data-state')).toBe('faded')
    fireEvent.mouseLeave(dot(/meets a plane/))
    expect(dot(/Momentum/).getAttribute('data-state')).toBe('plain')
    rerender(<GraphMap data={data()} selected={4} highlight={new Set()} onSelect={vi.fn()} />)
    fireEvent.mouseEnter(dot(/meets a plane/))
    expect(dot(/Momentum/).getAttribute('data-state')).toBe('selected')
    expect(dot(/plane is fixed/).getAttribute('data-state')).toBe('faded')
  })

  it('every idea shows its name, even with nothing selected', () => {
    const d = data([])
    d.ideas = [1, 2, 3, 4, 5].map((n) => ({
      id: n,
      name: `Idea ${n}`,
      text: `Statement ${n}`,
      group: 'session:a',
      sources: [],
      subjectId: 'math-aa-hl'
    }))
    render(<GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />)
    for (let n = 1; n <= 5; n++) expect(screen.getAllByText(`Idea ${n}`).length).toBeGreaterThan(0)
  })

  it('zoomed out past labelsUntil, idea names fade and area names take over; a selected one stays', () => {
    const view = { ...DEFAULT_VIEW, labelsUntil: 1.5 }
    const { container, rerender } = render(
      <GraphMap
        data={data()}
        selected={null}
        highlight={new Set()}
        onSelect={vi.fn()}
        view={view}
      />
    )
    const labels = [...container.querySelectorAll('.graph-label')]
    expect(labels.length).toBeGreaterThan(0)
    for (const l of labels) expect(l.getAttribute('data-fade')).toBe('0')
    const area = container.querySelector('.graph-subject')!
    expect(area.getAttribute('data-fade')).toBe('1')
    rerender(
      <GraphMap data={data()} selected={4} highlight={new Set()} onSelect={vi.fn()} view={view} />
    )
    const own = dot(/Momentum/).querySelector('.graph-label')!
    expect(own.getAttribute('data-fade')).toBe('1')
  })

  it('an area name that is off or invisible takes no room from idea names', () => {
    const labelled3 = (view: typeof DEFAULT_VIEW): boolean => {
      const { container } = render(
        <GraphMap
          data={data()}
          selected={null}
          highlight={new Set()}
          onSelect={vi.fn()}
          view={view}
        />
      )
      const has = !!container.querySelector('[data-idea="3"] .graph-label')
      cleanup()
      return has
    }
    expect(labelled3({ ...DEFAULT_VIEW, areaNames: false })).toBe(true)
    // Zoomed in far past labelsUntil, the area names are invisible.
    expect(labelled3(DEFAULT_VIEW)).toBe(true)
  })

  it('a big graph opened at a low zoom still shows its idea names with the default view', () => {
    const d = data([])
    d.ideas = Array.from({ length: 300 }, (_, n) => ({
      id: n + 1,
      name: `Idea ${n + 1}`,
      text: `Statement ${n + 1}`,
      group: 'session:a',
      sources: [],
      subjectId: 'math-aa-hl'
    }))
    const { container } = render(
      <GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const labels = [...container.querySelectorAll('.graph-label')]
    expect(labels.length).toBeGreaterThan(0)
    for (const l of labels) expect(l.getAttribute('data-fade')).toBe('1')
  })

  it('area names can be switched off', () => {
    const { container } = render(
      <GraphMap
        data={data()}
        selected={null}
        highlight={new Set()}
        onSelect={vi.fn()}
        view={{ ...DEFAULT_VIEW, areaNames: false }}
      />
    )
    expect(container.querySelector('.graph-subject')).toBeNull()
  })

  it("puts each subject's name just above its ideas, clear of the dots", () => {
    const { container } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const name = screen.getByText('Mathematics: analysis and approaches HL')
    const ys = [1, 2, 3].map((id) => {
      const t = container.querySelector(`[data-idea="${id}"]`)!.getAttribute('transform')!
      return Number(/translate\(\S+ (\S+)\)/.exec(t)![1])
    })
    expect(Number(name.getAttribute('y'))).toBeLessThan(Math.min(...ys))
  })

  it('a drag that starts on empty space pans the graph', () => {
    const { container } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const node = container.querySelector('[data-idea="1"]')!
    const before = node.getAttribute('transform')
    const svg = container.querySelector('svg')!
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 140, clientY: 130 })
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 140, clientY: 130 })
    expect(container.querySelector('[data-idea="1"]')!.getAttribute('transform')).not.toBe(before)
  })

  it('only one dot is a tab stop, and arrow keys move between dots', () => {
    const { container } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const stops = [...container.querySelectorAll('[data-idea]')].filter(
      (g) => g.getAttribute('tabindex') === '0'
    )
    expect(stops).toHaveLength(1)
    const first = stops[0] as HTMLElement
    first.focus()
    // Some direction from any dot has another dot in it; which one depends on the layout.
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'])
      if (document.activeElement === first) fireEvent.keyDown(first, { key })
    const now = document.activeElement as Element
    expect(now.getAttribute('data-idea')).not.toBe(first.getAttribute('data-idea'))
    expect(now.getAttribute('tabindex')).toBe('0')
  })

  it('keeps his panned view, and every dot in place, when a new idea arrives', () => {
    const { container, rerender } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const svg = container.querySelector('svg')!
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 140, clientY: 130 })
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 140, clientY: 130 })
    const panned = container.querySelector('[data-idea="1"]')!.getAttribute('transform')
    const more = data()
    more.ideas.push({ id: 5, text: 'A new idea about planes', group: 'session:a', sources: [] })
    more.links.push({ source: 5, target: 1 })
    rerender(<GraphMap data={more} selected={null} highlight={new Set()} onSelect={vi.fn()} />)
    expect(container.querySelector('[data-idea="5"]')).toBeTruthy()
    expect(container.querySelector('[data-idea="1"]')!.getAttribute('transform')).toBe(panned)
  })

  it('subject names never overlap, even when one subject dwarfs the rest', () => {
    // Made-up: one big subject and four small ones with long names.
    const mix: Array<[string, string, number]> = [
      ['math-aa-hl', 'Mathematics: analysis and approaches HL', 56],
      ['business-hl', 'Business management HL', 13],
      ['cs-sl', 'Computer science SL', 6],
      ['english-a-hl', 'English A: language and literature HL', 6],
      ['spanish-b-sl', 'Spanish B SL', 5]
    ]
    let id = 0
    const ideas = mix.flatMap(([sid, , n]) =>
      Array.from({ length: n }, () => ({
        id: ++id,
        text: `Idea ${id}`,
        group: 'g',
        sources: [],
        subjectId: sid
      }))
    )
    const { container } = render(
      <GraphMap
        data={{
          ideas,
          links: [],
          groups: [],
          total: ideas.length,
          subjects: mix.map(([sid, name, count]) => ({ id: sid, name, colour: '#888888', count }))
        }}
        selected={null}
        highlight={new Set()}
        onSelect={vi.fn()}
      />
    )
    const boxes = [...container.querySelectorAll('text.graph-subject')].map((t) => {
      const x = Number(t.getAttribute('x'))
      const y = Number(t.getAttribute('y'))
      const half = (t.textContent!.length * 8.6) / 2
      return [x - half, y - 16, x + half, y + 6]
    })
    expect(boxes).toHaveLength(5)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]]
        const apart = a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]
        expect(apart, `${i} and ${j}`).toBe(true)
      }
  })

  it("new ideas join their own subject's neighbourhood while the graph is open", () => {
    const make = (a: number, b: number, c: number): GraphMapData => {
      let id = 0
      const of = (sid: string, n: number): GraphMapData['ideas'] =>
        Array.from({ length: n }, () => ({
          id: ++id,
          text: `${sid} ${id}`,
          group: 'g',
          sources: [],
          subjectId: sid
        }))
      // Ids grow per subject, so earlier ideas keep their ids when more arrive.
      const A = of('a', a)
      id = 100
      const B = of('b', b)
      id = 200
      const C = of('c', c)
      const subjects = [
        { id: 'a', name: 'Alpha', colour: '#888888', count: a },
        { id: 'b', name: 'Beta', colour: '#888888', count: b },
        ...(c ? [{ id: 'c', name: 'Gamma', colour: '#888888', count: c }] : [])
      ].sort((x, y) => y.count - x.count)
      return { ideas: [...A, ...B, ...C], links: [], groups: [], total: a + b + c, subjects }
    }
    const { container, rerender } = render(
      <GraphMap data={make(12, 10, 0)} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    rerender(
      <GraphMap data={make(12, 18, 6)} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const pos = (id: number): { x: number; y: number } => {
      const t = container.querySelector(`[data-idea="${id}"]`)!.getAttribute('transform')!
      const m = /translate\((\S+) (\S+)\)/.exec(t)!
      return { x: Number(m[1]), y: Number(m[2]) }
    }
    const centre = (ids: number[]): { x: number; y: number } => {
      const ps = ids.map(pos)
      return {
        x: ps.reduce((n, p) => n + p.x, 0) / ps.length,
        y: ps.reduce((n, p) => n + p.y, 0) / ps.length
      }
    }
    const range = (from: number, to: number): number[] =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i)
    const oldA = centre(range(1, 12))
    const oldB = centre(range(101, 110))
    const newB = centre(range(111, 118))
    const d = (p: { x: number; y: number }, q: { x: number; y: number }): number =>
      Math.hypot(p.x - q.x, p.y - q.y)
    expect(d(newB, oldB)).toBeLessThan(d(newB, oldA))
  })

  it('a dot reached with the keyboard lights up and shows its label, like pointing at it', () => {
    const { container } = render(
      <GraphMap data={data()} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    fireEvent.focus(dot(/meets a plane/))
    expect(dot(/meets a plane/).getAttribute('data-state')).toBe('hovered')
    expect(container.querySelector('[data-idea="3"] text')).toBeTruthy()
    fireEvent.blur(dot(/meets a plane/))
    expect(dot(/meets a plane/).getAttribute('data-state')).toBe('plain')
  })

  it('a clearly overdue idea is drawn as fading; one that is only due looks as usual', () => {
    const d = data()
    d.ideas[0] = { ...d.ideas[0], fading: true, dim: true }
    d.ideas[1] = { ...d.ideas[1], fading: true, dim: false }
    render(<GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />)
    expect(
      dot(/plane is fixed/)
        .querySelector('circle')!
        .getAttribute('data-status')
    ).toBe('dim')
    expect(
      dot(/line is fixed/)
        .querySelector('circle')!
        .getAttribute('data-status')
    ).toBe('solid')
  })

  it('colours and names areas when the graph has them', () => {
    const d = data()
    d.subjects = undefined
    d.ideas = d.ideas.map((i, n) => ({ ...i, subjectId: undefined, areaId: n < 3 ? '1' : '' }))
    d.areas = [
      { id: '1', name: 'Mathematics', colour: '#A78BFA', count: 3 },
      { id: '', name: 'Unsorted', colour: '', count: 1 }
    ]
    const { container } = render(
      <GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const names = [...container.querySelectorAll('text.graph-subject')].map((t) => t.textContent)
    expect(names).toEqual(['Mathematics', 'Unsorted'])
  })

  it('draws a suggested next idea as a hollow dot that opens its card', () => {
    const d = data()
    d.next = [
      { id: 5, text: 'The distance from a point to a plane', areaId: null, tag: null, after: [1] }
    ]
    const onSelectNext = vi.fn()
    const { container } = render(
      <GraphMap
        data={d}
        selected={null}
        highlight={new Set()}
        onSelect={vi.fn()}
        onSelectNext={onSelectNext}
      />
    )
    const next = screen.getByRole('button', { name: /Not learned yet: The distance from a point/ })
    expect(next.getAttribute('data-next')).toBe('5')
    expect(container.querySelectorAll('line.graph-link-next')).toHaveLength(1)
    fireEvent.click(next)
    expect(onSelectNext).toHaveBeenCalledWith(5)
  })

  it('an idea is a pebble in one of three looks: a glass bead, a dot in a ring, a dotted ring (new look, batch 6)', () => {
    const d = data()
    d.ideas[0] = { ...d.ideas[0], due: '2999-01-01' }
    d.ideas[1] = { ...d.ideas[1], fading: true, dim: true }
    const { container } = render(
      <GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const known = dot(/plane is fixed/)
    const fading = dot(/line is fixed/)
    const learned = dot(/meets a plane/)
    const lookOf = (n: Element): string | null =>
      n.querySelector('.graph-pebble')!.getAttribute('data-look')
    expect([known, fading, learned].map(lookOf)).toEqual(['known', 'fading', 'learned'])
    const shapes = (n: Element): string[] =>
      [...n.querySelectorAll('.graph-pebble > *')].map((c) => c.getAttribute('class')!)
    expect(shapes(known)).toEqual(['graph-dot', 'graph-bead-shade', 'graph-bead-glint'])
    expect(shapes(learned)).toEqual(['graph-dot', 'graph-ring'])
    expect(shapes(fading)).toEqual(['graph-dot', 'graph-core'])
    const r = (n: Element, cls: string): number =>
      Number(n.querySelector(`.${cls}`)!.getAttribute('r'))
    // The bead is the largest, the ring sits outside its dot, the core inside the dotted ring.
    expect(r(known, 'graph-dot')).toBeGreaterThan(r(learned, 'graph-dot'))
    expect(r(learned, 'graph-ring')).toBeGreaterThan(r(learned, 'graph-dot'))
    expect(r(fading, 'graph-core')).toBeLessThan(r(fading, 'graph-dot'))
    // The bead's shading is one gradient, the same over any colour.
    expect(known.querySelector('.graph-bead-shade')!.getAttribute('fill')).toBe(
      'url(#graph-bead-shade)'
    )
    expect(container.querySelectorAll('#graph-bead-shade stop')).toHaveLength(3)
    // Each pebble carries its topic's colour, for all of its shapes.
    for (const n of [known, fading, learned]) {
      expect(
        n.querySelector<SVGGElement>('.graph-pebble')!.style.getPropertyValue('--dot')
      ).not.toBe('')
    }
    // No sand was added for the looks: the one faint layer behind the graph is all there is.
    expect(container.querySelectorAll('canvas')).toHaveLength(1)
  })

  it('the key says what the bead, the ringed dot, the dotted ring and the hollow dot mean', () => {
    const d = data()
    d.next = [
      { id: 5, text: 'The distance from a point to a plane', areaId: null, tag: null, after: [] }
    ]
    render(<GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />)
    const key = screen.getByRole('list', { name: 'What the dots mean' })
    expect(key.textContent).toBe('known welllearnedfading, time to reviewnext to learn')
    // Each look in the key is drawn with the same shapes as on the map.
    expect(
      [...key.querySelectorAll('.graph-key-dot .graph-pebble')].map((k) =>
        k.getAttribute('data-look')
      )
    ).toEqual(['known', 'learned', 'fading', 'next'])
    expect(key.querySelector('.graph-key-dot .graph-ring')).not.toBeNull()
    expect(key.querySelector('.graph-key-dot .graph-core')).not.toBeNull()
    expect(key.querySelector('.graph-key-dot .graph-bead-glint')).not.toBeNull()
  })

  it('a named idea is labelled by its whole name; an unnamed one by its cut statement', () => {
    const d = data()
    d.ideas[0].name = 'Planes from a normal'
    d.ideas[1].text = 'A line is fixed by a point and a direction vector, written r = a + t d'
    const { container } = render(
      <GraphMap data={d} selected={1} highlight={new Set([2])} onSelect={vi.fn()} />
    )
    const named = dot(/^Planes from a normal: A plane is fixed/)
    const lines = (el: Element | null): string =>
      [...(el?.querySelectorAll('tspan') ?? [])].map((t) => t.textContent).join(' ')
    expect(lines(named.querySelector('.graph-label'))).toBe('Planes from a normal')
    const unnamed = dot(/^A line is fixed/)
    expect(lines(unnamed.querySelector('.graph-label'))).toMatch(/…$/)
    expect(container.querySelectorAll('.graph-label').length).toBeGreaterThan(0)
  })

  it('a named next idea is read by its name', () => {
    const d = data()
    d.next = [
      {
        id: 5,
        name: 'Point-plane distance',
        text: 'The distance from a point to a plane',
        areaId: null,
        tag: null,
        after: [1]
      }
    ]
    render(<GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />)
    expect(
      screen.getByRole('button', {
        name: 'Not learned yet: Point-plane distance: The distance from a point to a plane'
      })
    ).toBeTruthy()
  })
})

describe('GraphMap glows (living graph design 2026-12-04)', () => {
  const ago = (days: number): string => {
    const d = new Date()
    d.setDate(d.getDate() - days)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  it('a glow is as bright as its subject is fresh', () => {
    const d = data()
    d.ideas = d.ideas.map((i) => ({
      ...i,
      active: i.subjectId === 'physics-sl' ? ago(20) : ago(1)
    }))
    const { container } = render(
      <GraphMap data={d} selected={null} highlight={new Set()} onSelect={vi.fn()} />
    )
    const strength = (i: number): string | null =>
      container.querySelector(`#graph-glow-${i}`)!.getAttribute('data-freshness')
    expect(strength(0)).toBe('1')
    expect(strength(1)).toBe('0.4')
    const stop = container.querySelector('#graph-glow-1 stop')!.getAttribute('style') ?? ''
    expect(stop).toContain('calc(var(--glow-strength) * 0.4)')
  })

  describe('regions', () => {
    const glowsOf = (view: Partial<typeof DEFAULT_VIEW>): HTMLElement[] => {
      const { container } = render(
        <GraphMap
          data={data()}
          selected={null}
          highlight={new Set()}
          onSelect={vi.fn()}
          onRenameArea={vi.fn()}
          view={{ ...DEFAULT_VIEW, ...view }}
        />
      )
      return [...container.querySelectorAll<HTMLElement>('.graph-glow')]
    }

    it('draws no glows with regions off', () => {
      expect(glowsOf({ regions: false })).toHaveLength(0)
    })

    it('groups by lesson: one glow per lesson, named by its label, no rename', () => {
      const g = glowsOf({ groupBy: 'lesson' })
      expect(g.map((e) => e.getAttribute('data-subject')).sort()).toEqual([
        'session:a',
        'session:b',
        'session:c'
      ])
      expect(screen.getByText('Planes')).toBeTruthy()
      expect(document.querySelector('[data-rename]')).toBeNull()
    })

    it('strength 0 gives glows no light; spread 2 draws wider glows than spread 1', () => {
      const { container } = render(
        <GraphMap
          data={data()}
          selected={null}
          highlight={new Set()}
          onSelect={vi.fn()}
          view={{ ...DEFAULT_VIEW, strength: 0 }}
        />
      )
      const stop = container.querySelector<SVGStopElement>('radialGradient stop')!
      expect(stop.style.stopOpacity).toContain('* 0)')
      cleanup()
      const r = (spread: number): number => Number(glowsOf({ spread })[0].getAttribute('r'))
      const r1 = r(1)
      cleanup()
      expect(r(2)).toBeGreaterThan(r1)
    })

    it('regions off keeps the area names (their own switch), with no glows', () => {
      const { container } = render(
        <GraphMap
          data={data()}
          selected={null}
          highlight={new Set()}
          onSelect={vi.fn()}
          view={{ ...DEFAULT_VIEW, regions: false, areaNames: true, labelsUntil: 1.5 }}
        />
      )
      expect(container.querySelector('.graph-glow')).toBeNull()
      expect(container.querySelectorAll('.graph-subject').length).toBeGreaterThan(0)
    })

    it('grouping by lesson copes with no ideas and with one', () => {
      const view = { ...DEFAULT_VIEW, groupBy: 'lesson' as const }
      const none = { ...data(), ideas: [], links: [] }
      render(
        <GraphMap
          data={none}
          selected={null}
          highlight={new Set()}
          onSelect={vi.fn()}
          view={view}
        />
      )
      cleanup()
      const one = { ...data(), ideas: data().ideas.slice(0, 1), links: [] }
      render(
        <GraphMap data={one} selected={null} highlight={new Set()} onSelect={vi.fn()} view={view} />
      )
    })

    it('softness moves the gradient middle stop', () => {
      const { container } = render(
        <GraphMap
          data={data()}
          selected={null}
          highlight={new Set()}
          onSelect={vi.fn()}
          view={{ ...DEFAULT_VIEW, softness: 2 }}
        />
      )
      const stops = container.querySelectorAll('radialGradient')[0].querySelectorAll('stop')
      expect(Number(stops[1].getAttribute('offset'))).toBeCloseTo(0.275)
    })
  })
})

describe('GraphMap dragging dots and settling', () => {
  const at = (c: HTMLElement, id: number): [number, number] => {
    const m = /translate\((\S+) (\S+)\)/.exec(
      c.querySelector(`[data-idea="${id}"]`)!.getAttribute('transform')!
    )!
    return [Number(m[1]), Number(m[2])]
  }
  const everyDot = (c: HTMLElement): string =>
    [1, 2, 3, 4]
      .map((id) =>
        at(c, id)
          .map((n) => n.toFixed(3))
          .join(',')
      )
      .join('|')
  const lc = (pins: Record<string, { x: number; y: number }> = {}): ReturnType<typeof vi.fn> => {
    const invoke = vi.fn(async (channel: string) =>
      channel === 'graph:pins-get' ? pins : undefined
    )
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    return invoke
  }
  const frames = (): { queue: Array<() => void>; cancel: ReturnType<typeof vi.fn> } => {
    const queue: Array<() => void> = []
    const cancel = vi.fn()
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => queue.push(cb))
    vi.stubGlobal('cancelAnimationFrame', cancel)
    return { queue, cancel }
  }
  const media = (reduce: boolean): void => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: reduce, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    )
  }
  const flush = (queue: Array<() => void>): void => {
    const run = queue.splice(0)
    act(() => run.forEach((f) => f()))
  }
  const map = (view = DEFAULT_VIEW, onSelect = vi.fn(), resetKey?: number): JSX.Element => (
    <GraphMap
      data={data()}
      selected={null}
      highlight={new Set()}
      onSelect={onSelect}
      view={view}
      pinsResetKey={resetKey}
    />
  )

  it('moves the dot with the pointer, saves its pin, and does not open it', async () => {
    const invoke = lc()
    frames()
    const onSelect = vi.fn()
    const { container } = render(map(DEFAULT_VIEW, onSelect))
    await act(async () => undefined)
    const node = container.querySelector('[data-idea="1"]')!
    const [x0, y0] = at(container, 1)
    const others = at(container, 4)
    fireEvent.pointerDown(node, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 130, clientY: 100 })
    const [x1, y1] = at(container, 1)
    expect(x1 - x0).toBeCloseTo(30, 5)
    expect(y1).toBeCloseTo(y0, 5)
    expect(at(container, 4)).toEqual(others)
    fireEvent.pointerUp(node, { pointerId: 1, clientX: 130, clientY: 100 })
    fireEvent.click(node)
    expect(onSelect).not.toHaveBeenCalled()
    const call = invoke.mock.calls.find((c) => c[0] === 'graph:pins-set')!
    expect(call[1]).toMatchObject({ id: 1 })
    expect(Number.isFinite(call[1].x) && Number.isFinite(call[1].y)).toBe(true)
  })

  it('a press that does not pass the drag threshold is still a click', async () => {
    const invoke = lc()
    frames()
    const onSelect = vi.fn()
    const { container } = render(map(DEFAULT_VIEW, onSelect))
    await act(async () => undefined)
    const node = container.querySelector('[data-idea="2"]')!
    fireEvent.pointerDown(node, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 101, clientY: 101 })
    fireEvent.pointerUp(node, { pointerId: 1, clientX: 101, clientY: 101 })
    fireEvent.click(node)
    expect(onSelect).toHaveBeenCalledWith(2)
    expect(invoke.mock.calls.some((c) => c[0] === 'graph:pins-set')).toBe(false)
  })

  it('after a release the others settle round the pin, one frame at a time', async () => {
    lc()
    media(false)
    const { queue } = frames()
    const { container } = render(map())
    await act(async () => undefined)
    const node = container.querySelector('[data-idea="1"]')!
    fireEvent.pointerDown(node, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 160, clientY: 120 })
    fireEvent.pointerUp(node, { pointerId: 1, clientX: 160, clientY: 120 })
    const pinned = at(container, 1)
    const seen = new Set([everyDot(container)])
    for (let i = 0; i < 80 && queue.length; i++) {
      flush(queue)
      seen.add(everyDot(container))
      expect(at(container, 1)).toEqual(pinned)
    }
    expect(seen.size).toBeGreaterThan(2)
    expect(queue).toHaveLength(0)
  })

  it('a physics change animates over several frames and ends where reduced motion jumps', async () => {
    lc()
    media(false)
    const { queue } = frames()
    const stronger = { ...DEFAULT_VIEW, repulsion: DEFAULT_VIEW.repulsion * 3 }
    const a = render(map())
    await act(async () => undefined)
    const start = everyDot(a.container)
    a.rerender(map(stronger))
    const seen = new Set<string>()
    for (let i = 0; i < 80 && queue.length; i++) {
      flush(queue)
      seen.add(everyDot(a.container))
    }
    expect(seen.size).toBeGreaterThan(2)
    const last = everyDot(a.container)
    expect(last).not.toBe(start)
    a.unmount()

    media(true)
    const b = render(map())
    await act(async () => undefined)
    b.rerender(map(stronger))
    expect(everyDot(b.container)).toBe(last)
  })

  it('a change that arrives mid-animation starts from where the dots are on screen', async () => {
    lc()
    media(false)
    const { queue } = frames()
    const a = render(map())
    await act(async () => undefined)
    a.rerender(map({ ...DEFAULT_VIEW, repulsion: DEFAULT_VIEW.repulsion * 3 }))
    flush(queue)
    flush(queue)
    const midway = everyDot(a.container)
    a.rerender(map({ ...DEFAULT_VIEW, repulsion: DEFAULT_VIEW.repulsion * 3, linkLength: 140 }))
    expect(everyDot(a.container)).toBe(midway)
  })

  it('cancels a pending frame when it goes away', async () => {
    lc()
    media(false)
    const { cancel } = frames()
    const a = render(map())
    await act(async () => undefined)
    a.rerender(map({ ...DEFAULT_VIEW, friction: 0.2 }))
    a.unmount()
    expect(cancel).toHaveBeenCalled()
  })

  it('ignores a pin for an idea that is not drawn, and holds one that is', async () => {
    lc()
    const plain = render(map())
    await act(async () => undefined)
    const base = everyDot(plain.container)
    plain.unmount()
    lc({ '99': { x: 1, y: 1 } })
    const stray = render(map())
    await act(async () => undefined)
    expect(everyDot(stray.container)).toBe(base)
    stray.unmount()
    lc({ '1': { x: 5000, y: 5000 } })
    const held = render(map())
    await act(async () => undefined)
    expect(everyDot(held.container)).not.toBe(base)
  })

  it('lets go of his pins and settles again when told to', async () => {
    const invoke = lc({ '1': { x: 5000, y: 5000 } })
    media(true)
    frames()
    const a = render(map(DEFAULT_VIEW, vi.fn(), 0))
    await act(async () => undefined)
    const held = everyDot(a.container)
    invoke.mockClear()
    a.rerender(map(DEFAULT_VIEW, vi.fn(), 1))
    expect(everyDot(a.container)).not.toBe(held)
  })

  it('a reset that comes with a physics change settles with no pins', async () => {
    lc({ '1': { x: 300, y: 300 } })
    media(true)
    frames()
    const a = render(map(DEFAULT_VIEW, vi.fn(), 0))
    await act(async () => undefined)
    const held = at(a.container, 1)
    a.rerender(map({ ...DEFAULT_VIEW, repulsion: DEFAULT_VIEW.repulsion * 2 }, vi.fn(), 1))
    expect(at(a.container, 1)).not.toEqual(held)
  })

  it('draws no ideas until his pins have answered, then lays out once with them', async () => {
    let answer: (v: Record<string, { x: number; y: number }>) => void = () => undefined
    const invoke = vi.fn(
      (channel: string) =>
        new Promise((res) => {
          if (channel === 'graph:pins-get') answer = res as typeof answer
        })
    )
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    layoutSpy.mockClear()
    const { container } = render(map())
    expect(container.querySelectorAll('[data-idea]')).toHaveLength(0)
    expect(layoutSpy).not.toHaveBeenCalled()
    await act(async () => answer({ '1': { x: 5000, y: 5000 } }))
    expect(container.querySelectorAll('[data-idea]')).toHaveLength(4)
    expect(layoutSpy).toHaveBeenCalledTimes(1)
    const opts = layoutSpy.mock.calls[0][4] as { pins: Map<number, { x: number; y: number }> }
    expect(opts.pins.get(1)).toEqual({ x: 5000, y: 5000 })
    expect(layoutSpy.mock.results[0].value.get(1)).toEqual({ x: 5000, y: 5000 })
  })

  it('lays out without pins when asking for them fails', async () => {
    const invoke = vi.fn(() => Promise.reject(new Error('no')))
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    const { container } = render(map())
    await act(async () => undefined)
    expect(container.querySelectorAll('[data-idea]')).toHaveLength(4)
  })
})

describe('GraphMap regrouping, hiding and area names (final review fixes)', () => {
  const at = (c: HTMLElement, id: number): [number, number] => {
    const m = /translate\((\S+) (\S+)\)/.exec(
      c.querySelector(`[data-idea="${id}"]`)!.getAttribute('transform')!
    )!
    return [Number(m[1]), Number(m[2])]
  }
  /** How far apart two dots are, over how far apart two others are: unchanged by a refit. */
  const ratio = (c: HTMLElement, a: [number, number], b: [number, number]): number => {
    const d = (p: number, q: number): number =>
      Math.hypot(...at(c, p).map((v, i) => v - at(c, q)[i]))
    return d(...a) / d(...b)
  }
  const lc = (pins: Record<string, { x: number; y: number }> = {}): void => {
    const invoke = vi.fn(async (channel: string) =>
      channel === 'graph:pins-get' ? pins : undefined
    )
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  }
  const frames = (): Array<() => void> => {
    const queue: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => queue.push(cb))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    return queue
  }
  const media = (reduce: boolean): void => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: reduce, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    )
  }
  const map = (view = DEFAULT_VIEW, hidden = false): JSX.Element => (
    <GraphMap
      data={data()}
      selected={null}
      highlight={new Set()}
      onSelect={vi.fn()}
      view={view}
      hidden={hidden}
    />
  )
  const byLesson = { ...DEFAULT_VIEW, groupBy: 'lesson' as const }

  it('switching Group by moves the dots towards the new groups while the graph is open', async () => {
    lc()
    media(true)
    frames()
    const a = render(map())
    await act(async () => undefined)
    // By subject, ideas 1, 2 and 3 share a group; by lesson, 2 has its own (session:b).
    const before = ratio(a.container, [1, 2], [1, 3])
    a.rerender(map(byLesson))
    const after = ratio(a.container, [1, 2], [1, 3])
    expect(Math.abs(after - before) / before).toBeGreaterThan(0.05)
  })

  it('a regroup settles from where the dots are towards the new ring places, pins held', async () => {
    lc({ '1': { x: 40, y: 40 } })
    media(true)
    frames()
    const a = render(map())
    await act(async () => undefined)
    settleSpy.mockClear()
    a.rerender(map(byLesson))
    expect(settleSpy).toHaveBeenCalledTimes(1)
    const [, , from, , opts] = settleSpy.mock.calls[0] as [
      unknown,
      unknown,
      Map<number, { x: number; y: number }>,
      unknown,
      {
        anchors: Map<number, { x: number; y: number }>
        pins: Map<number, { x: number; y: number }>
      }
    ]
    expect(from.get(1)).toEqual({ x: 40, y: 40 })
    const rings = subjectAnchors(
      data().groups.map((g) => ({ id: g.key, count: g.count })),
      600
    )
    expect(opts.anchors.get(2)).toEqual(rings.get('session:b'))
    expect(opts.anchors.get(4)).toEqual(rings.get('session:c'))
    expect(opts.pins.get(1)).toEqual({ x: 40, y: 40 })
    const last = settleSpy.mock.results[0].value as Array<Map<number, { x: number; y: number }>>
    expect(last[last.length - 1].get(1)).toEqual({ x: 40, y: 40 })
  })

  const dots = (c: HTMLElement): string => [1, 2, 3, 4].map((id) => at(c, id).join(',')).join('|')
  const flushAll = (queue: Array<() => void>): void => {
    for (let i = 0; i < 80 && queue.length; i++) {
      const run = queue.splice(0)
      act(() => run.forEach((f) => f()))
    }
  }
  /** Where a change ends up, worked out with reduced motion (which jumps straight there). */
  const endOf = async (to: typeof DEFAULT_VIEW): Promise<string> => {
    media(true)
    const b = render(map())
    await act(async () => undefined)
    b.rerender(map(to))
    const end = dots(b.container)
    b.unmount()
    media(false)
    return end
  }

  it('a regroup animates frame by frame unless motion is reduced', async () => {
    lc()
    const end = await endOf(byLesson)
    const queue = frames()
    const a = render(map())
    await act(async () => undefined)
    a.rerender(map(byLesson))
    const seen = new Set([dots(a.container)])
    for (let i = 0; i < 80 && queue.length; i++) {
      const run = queue.splice(0)
      act(() => run.forEach((f) => f()))
      seen.add(dots(a.container))
    }
    expect(seen.size).toBeGreaterThan(2)
    expect(dots(a.container)).toBe(end)
  })

  it('while hidden, a settle jumps straight to its end', async () => {
    lc()
    const stronger = { ...DEFAULT_VIEW, repulsion: DEFAULT_VIEW.repulsion * 3 }
    const end = await endOf(stronger)
    const queue = frames()
    const a = render(map(DEFAULT_VIEW, true))
    await act(async () => undefined)
    a.rerender(map(stronger, true))
    expect(dots(a.container)).toBe(end)
    flushAll(queue)
    a.rerender(map(stronger, false))
    expect(dots(a.container)).toBe(end)
  })

  it('hiding mid-animation stops the frames and shows where the settle ends', async () => {
    lc()
    const stronger = { ...DEFAULT_VIEW, repulsion: DEFAULT_VIEW.repulsion * 3 }
    const end = await endOf(stronger)
    const queue = frames()
    const a = render(map())
    await act(async () => undefined)
    a.rerender(map(stronger))
    const run = queue.splice(0)
    act(() => run.forEach((f) => f()))
    expect(dots(a.container)).not.toBe(end)
    a.rerender(map(stronger, true))
    expect(dots(a.container)).toBe(end)
    // A frame already asked for changes nothing once hidden.
    flushAll(queue)
    expect(dots(a.container)).toBe(end)
  })

  const areaData = (): GraphMapData => {
    const d = data()
    d.subjects = undefined
    d.ideas = d.ideas.map((i, n) => ({ ...i, subjectId: undefined, areaId: n < 3 ? '1' : '2' }))
    d.areas = [
      { id: '1', name: 'Mathematics', colour: '#A78BFA', count: 3 },
      { id: '2', name: 'Physics', colour: '#F87171', count: 1 }
    ]
    return d
  }
  const areaMap = (view = DEFAULT_VIEW): JSX.Element => (
    <GraphMap
      data={areaData()}
      selected={null}
      highlight={new Set()}
      onSelect={vi.fn()}
      onRenameArea={vi.fn()}
      view={view}
    />
  )

  it('an invisible area name is no tab stop, is hidden from screen readers and cannot be renamed', () => {
    // At the opening zoom (the default view) the area names are faded out.
    const { container } = render(areaMap())
    const names = [...container.querySelectorAll('text.graph-subject')]
    expect(names.length).toBe(2)
    for (const n of names) {
      expect(n.getAttribute('data-fade')).toBe('0')
      expect(n.getAttribute('tabindex')).toBe('-1')
      expect(n.getAttribute('aria-hidden')).toBe('true')
      expect(n.getAttribute('role')).toBeNull()
      fireEvent.click(n)
      fireEvent.keyDown(n, { key: 'Enter' })
    }
    expect(container.querySelector('.area-rename')).toBeNull()
  })

  it('a visible area name is a tab stop that opens the rename box', () => {
    const { container } = render(areaMap({ ...DEFAULT_VIEW, labelsUntil: 1.5 }))
    const name = screen.getByRole('button', { name: 'Rename the area Mathematics' })
    expect(Number(name.getAttribute('data-fade'))).toBeGreaterThan(0)
    expect(name.getAttribute('tabindex')).toBe('0')
    expect(name.getAttribute('aria-hidden')).toBeNull()
    fireEvent.click(name)
    expect(container.querySelector('.area-rename')).not.toBeNull()
  })
})
