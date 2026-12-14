/**
 * Positions for a drawn graph (the home screen's and the graph view's): linked ideas pull together, all ideas push apart a
 * little, and everything is drawn towards the middle. Run for a fixed number of steps up front
 * (no animation), from starting points and a random source both fixed by the ids, so the same
 * graph always comes out the same and nothing moves while he looks at it.
 */
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum
} from 'd3-force'
import { DEFAULT_VIEW, type GraphViewSettings } from '../../../core/graph/view-settings'

/** The forces he can tune in the graph view's settings. */
export type Physics = Pick<
  GraphViewSettings,
  'repulsion' | 'linkPull' | 'linkLength' | 'centrePull' | 'groupPull' | 'friction'
>

/** The free layout's own numbers (one source: the view settings' defaults). */
export const DEFAULT_PHYSICS: Physics = {
  repulsion: DEFAULT_VIEW.repulsion,
  linkPull: DEFAULT_VIEW.linkPull,
  linkLength: DEFAULT_VIEW.linkLength,
  centrePull: DEFAULT_VIEW.centrePull,
  groupPull: DEFAULT_VIEW.groupPull,
  friction: DEFAULT_VIEW.friction
}

/** How strongly an idea is drawn to its subject's place on the home screen. */
const ANCHOR_PULL = 0.14

/** Kin links (ideas sharing a tag or a lesson, never drawn) pull this share of a real link's
 * pull, at this multiple of its length (2026-12-06). */
const KIN_PULL = 0.4
const KIN_LENGTH = 1.15

/** The kin links among the ideas being laid out, as d3 link data. */
function kinEdges(
  kin: ReadonlyArray<{ source: number; target: number }> | undefined,
  known: Set<number>
): Array<SimulationLinkDatum<Node>> {
  return (kin ?? [])
    .filter((l) => known.has(l.source) && known.has(l.target) && l.source !== l.target)
    .map((l) => ({ source: l.source, target: l.target }))
}

/** Adds the kin force, only when there are kin: an empty force would still shift the numbers. */
function addKin(
  simulation: Simulation<Node, undefined>,
  edges: Array<SimulationLinkDatum<Node>>,
  link: { length: number; pull: number }
): void {
  if (!edges.length) return
  simulation.force(
    'kin',
    forceLink<Node, SimulationLinkDatum<Node>>(edges)
      .id((n) => n.id)
      .distance(link.length * KIN_LENGTH)
      .strength(link.pull * KIN_PULL)
  )
}

/** Total simulation steps an animated settle covers. */
const SETTLE_TICKS = 120

interface Node extends SimulationNodeDatum {
  id: number
}

/** A small seeded random generator (LCG), so d3's tie-breaking jitter is repeatable. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

export function layoutGraph(
  nodes: Array<{ id: number }>,
  links: Array<{ source: number; target: number }>,
  size: { w: number; h: number },
  ticks = 300,
  /** clamp: keep every node inside the box (the home graph). The graph view pans and zooms,
   * so it lets the layout keep its natural shape instead of piling nodes on the edges.
   * previous: the last layout; ideas already in it stay exactly where they were, and new ideas
   * start beside an idea they link to, so nothing he has looked at moves. */
  opts: {
    clamp?: boolean
    previous?: Map<number, { x: number; y: number }>
    /** Where each idea's subject lives: it is pulled there instead of the middle. */
    anchors?: Map<number, { x: number; y: number }>
    /** Free layout only: the forces' numbers (default: today's). */
    physics?: Physics
    /** Ideas held exactly where he put them; ids not in the graph are ignored. */
    pins?: Map<number, { x: number; y: number }>
    /** Similar ideas (see core/graph/kin): pulled gently together, never drawn. */
    kin?: ReadonlyArray<{ source: number; target: number }>
  } = {}
): Map<number, { x: number; y: number }> {
  const clampToBox = opts.clamp ?? true
  const out = new Map<number, { x: number; y: number }>()
  if (!nodes.length) return out
  const cx = size.w / 2
  const cy = size.h / 2
  const pad = 24

  // Start on a spiral, in id order, so the result depends only on the graph.
  const sim: Node[] = [...nodes]
    .sort((a, b) => a.id - b.id)
    .map((n, i) => {
      const angle = i * 2.399963 // the golden angle, so starting points never coincide
      const r = 12 * Math.sqrt(i)
      return { id: n.id, x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) }
    })
  const previous = opts.previous
  if (previous?.size) {
    const near = (id: number): { x: number; y: number } | undefined => {
      for (const l of links) {
        const other = l.source === id ? l.target : l.target === id ? l.source : null
        const p = other === null ? undefined : previous.get(other)
        if (p) return p
      }
      return undefined
    }
    const pts = [...previous.values()]
    const mid = {
      x: pts.reduce((n, p) => n + p.x, 0) / pts.length,
      y: pts.reduce((n, p) => n + p.y, 0) / pts.length
    }
    sim.forEach((n, i) => {
      const was = previous.get(n.id)
      if (was) {
        n.x = n.fx = was.x
        n.y = n.fy = was.y
        return
      }
      const base = opts.anchors?.get(n.id) ?? near(n.id) ?? mid
      const angle = i * 2.399963
      n.x = base.x + 40 * Math.cos(angle)
      n.y = base.y + 40 * Math.sin(angle)
    })
  }
  const anchors = opts.anchors?.size ? opts.anchors : null
  // Ideas start near their subject's place, so each neighbourhood forms where it belongs.
  if (anchors && !previous?.size)
    sim.forEach((n, i) => {
      const a = anchors.get(n.id)
      if (!a) return
      const angle = i * 2.399963
      const r = 10 * Math.sqrt(i % 40)
      n.x = a.x + r * Math.cos(angle)
      n.y = a.y + r * Math.sin(angle)
    })
  const known = new Set(sim.map((n) => n.id))
  for (const n of sim) {
    const pin = opts.pins?.get(n.id)
    if (pin) {
      n.x = n.fx = pin.x
      n.y = n.fy = pin.y
    }
  }
  const physics = opts.physics ?? DEFAULT_PHYSICS
  const edges: Array<SimulationLinkDatum<Node>> = links
    .filter((l) => known.has(l.source) && known.has(l.target) && l.source !== l.target)
    .map((l) => ({ source: l.source, target: l.target }))

  const simulation = forceSimulation(sim)
    .randomSource(seeded(nodes.length * 7919 + edges.length))
    .force(
      'link',
      forceLink<Node, SimulationLinkDatum<Node>>(edges)
        .id((n) => n.id)
        .distance(clampToBox ? 70 : physics.linkLength)
        .strength(clampToBox ? 0.9 : physics.linkPull)
    )
    .force('charge', forceManyBody().strength(clampToBox ? -320 : physics.repulsion))
    .force('collide', forceCollide(clampToBox ? 30 : 26))
    // In a box the layout is spread wide; free, it is pulled into a round, compact cloud so
    // separate lessons sit near each other instead of drifting apart.
    .force(
      'x',
      anchors
        ? forceX<Node>((n) => anchors.get(n.id)?.x ?? cx).strength(
            clampToBox ? ANCHOR_PULL : physics.groupPull
          )
        : forceX(cx).strength(clampToBox ? 0.02 : physics.centrePull)
    )
    .force(
      'y',
      anchors
        ? forceY<Node>((n) => anchors.get(n.id)?.y ?? cy).strength(
            clampToBox ? ANCHOR_PULL : physics.groupPull
          )
        : forceY(cy).strength(clampToBox ? 0.06 : physics.centrePull)
    )
    // With anchors the subjects keep their places; without, the cloud is kept centred.
    .force('center', anchors ? null : forceCenter(cx, cy))
    .velocityDecay(clampToBox ? 0.4 : physics.friction)
    .stop()
  addKin(simulation, kinEdges(opts.kin, known), {
    length: clampToBox ? 70 : physics.linkLength,
    pull: clampToBox ? 0.9 : physics.linkPull
  })
  simulation.tick(ticks)

  const clamp = (v: number, max: number): number => Math.min(max - pad, Math.max(pad, v))
  if (!clampToBox) {
    for (const n of sim) out.set(n.id, { x: n.x ?? cx, y: n.y ?? cy })
    return out
  }
  for (const n of sim)
    out.set(n.id, {
      x: Math.min(size.w, Math.max(0, clamp(n.x ?? cx, size.w))),
      y: Math.min(size.h, Math.max(0, clamp(n.y ?? cy, size.h)))
    })
  return out
}

/**
 * The free layout as an animation: starts from `from` (only pins are fixed), runs 120 steps and
 * records the positions every few steps. Frame 0 is `from`; the last frame is the settled layout.
 */
export function settleFrames(
  nodes: Array<{ id: number }>,
  links: Array<{ source: number; target: number }>,
  from: Map<number, { x: number; y: number }>,
  physics: Physics,
  opts: {
    anchors?: Map<number, { x: number; y: number }>
    pins?: Map<number, { x: number; y: number }>
    frames?: number
    /** Similar ideas (see core/graph/kin): pulled gently together, never drawn. */
    kin?: ReadonlyArray<{ source: number; target: number }>
  } = {}
): Array<Map<number, { x: number; y: number }>> {
  const count = Math.max(1, Math.floor(opts.frames ?? 60))
  const sim: Node[] = [...nodes]
    .sort((a, b) => a.id - b.id)
    .map((n) => {
      const pin = opts.pins?.get(n.id)
      const p = pin ?? from.get(n.id) ?? { x: 0, y: 0 }
      const node: Node = { id: n.id, x: p.x, y: p.y }
      if (pin) {
        node.fx = pin.x
        node.fy = pin.y
      }
      return node
    })
  const snap = (): Map<number, { x: number; y: number }> =>
    new Map(sim.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]))
  const frames = [snap()]
  if (!sim.length) {
    while (frames.length < count) frames.push(new Map())
    return frames
  }
  const known = new Set(sim.map((n) => n.id))
  const edges: Array<SimulationLinkDatum<Node>> = links
    .filter((l) => known.has(l.source) && known.has(l.target) && l.source !== l.target)
    .map((l) => ({ source: l.source, target: l.target }))
  const anchors = opts.anchors?.size ? opts.anchors : null
  const cx = sim.reduce((n, p) => n + (p.x ?? 0), 0) / sim.length
  const cy = sim.reduce((n, p) => n + (p.y ?? 0), 0) / sim.length
  const simulation = forceSimulation(sim)
    .randomSource(seeded(nodes.length * 7919 + edges.length))
    .force(
      'link',
      forceLink<Node, SimulationLinkDatum<Node>>(edges)
        .id((n) => n.id)
        .distance(physics.linkLength)
        .strength(physics.linkPull)
    )
    .force('charge', forceManyBody().strength(physics.repulsion))
    .force('collide', forceCollide(26))
    .force(
      'x',
      anchors
        ? forceX<Node>((n) => anchors.get(n.id)?.x ?? cx).strength(physics.groupPull)
        : forceX(cx).strength(physics.centrePull)
    )
    .force(
      'y',
      anchors
        ? forceY<Node>((n) => anchors.get(n.id)?.y ?? cy).strength(physics.groupPull)
        : forceY(cy).strength(physics.centrePull)
    )
    .velocityDecay(physics.friction)
    .stop()
  addKin(simulation, kinEdges(opts.kin, known), {
    length: physics.linkLength,
    pull: physics.linkPull
  })
  const step = Math.ceil(SETTLE_TICKS / count)
  let done = 0
  while (frames.length < count) {
    const last = frames.length === count - 1
    const n = last ? SETTLE_TICKS - done : Math.min(step, SETTLE_TICKS - done)
    simulation.tick(Math.max(0, n))
    done += Math.max(0, n)
    frames.push(snap())
  }
  return frames
}
