/**
 * Where the lesson's ink curve runs (run 2 of the new build, 2026-12-12). The plan's shape
 * (core/lesson/plan-shape) says which column and strand each step is in; this file turns that
 * into points and strokes inside a frame of any size, so the small curve in the lesson bar and
 * the large map are the same drawing at two sizes. Plain numbers with no DOM.
 */
import type { PlanShape } from '../../../core/lesson/plan-shape'

export interface CurveFrame {
  width: number
  height: number
  /** Room left and right of the first and last column. */
  padX: number
  padTop: number
  padBottom: number
  /** The most room between two strands. They move closer when the frame is short. */
  laneGap: number
  /** The least height the curve keeps for its own climb, however many strands there are. */
  minRise: number
  /** How long the stroke runs into a first step from the left. */
  lead: number
}

export interface Point {
  x: number
  y: number
}

export interface Strand {
  /** The step it leaves; null for the stroke that runs into a first step. */
  from: string | null
  to: string
  /** The stroke, as an SVG path. */
  d: string
  /** Points along it, start to end, for the dot to ride. */
  along: Point[]
}

export interface CurveLayout {
  points: Map<string, Point>
  strands: Strand[]
  /** Where the dot waits before the first step has begun. */
  start: Point
}

/**
 * How far up its climb the curve is at `u` (0–1 across): a flat foot, one sweep, a level top.
 * The shape of the app's mark, and of learning something: slow, then fast, then settled.
 */
export function climb(u: number): number {
  const t = Math.min(1, Math.max(0, u))
  return 0.1 * t + 0.9 * t * t * (3 - 2 * t)
}

/** How steeply it climbs at `u`. */
function steep(u: number): number {
  const t = Math.min(1, Math.max(0, u))
  return 0.1 + 5.4 * t * (1 - t)
}

const n = (v: number): string => v.toFixed(1)

/** How many points a strand is cut into for the dot's ride. */
const CUTS = 16

/** The line the strands follow: where it is at `u` (0–1 of its band) and how fast it moves. */
interface Profile {
  at: (u: number) => number
  steep: (u: number) => number
}

const CLIMB: Profile = { at: climb, steep }

/**
 * A stem's sway: straight out of the ground, a lean to one side, a lean back to the other,
 * straight again at the top. Never past 0.12 and 0.88 of the band.
 */
const SWAY: Profile = {
  at: (u) => 0.5 + 0.5 * Math.sin(2 * Math.PI * u) * Math.sin(Math.PI * u),
  steep: (u) =>
    0.5 *
    (2 * Math.PI * Math.cos(2 * Math.PI * u) * Math.sin(Math.PI * u) +
      Math.PI * Math.sin(2 * Math.PI * u) * Math.cos(Math.PI * u))
}

export function layoutCurve(shape: PlanShape, frame: CurveFrame): CurveLayout {
  return lay(shape, frame, CLIMB, 0, (p) => p)
}

/** The frame of the plan drawn as a tree: it grows from the bottom up, strands side by side. */
export interface TreeFrame {
  width: number
  height: number
  /** Room left and right of the outer strands. */
  padX: number
  /** Room under the first row and over the last. */
  padY: number
  /** The most room between two strands. */
  laneGap: number
  /** The room the stem keeps to sway in. */
  sway: number
  /** How much higher a step sits than the one beside it on its left, so no two share a height. */
  stagger: number
  /** How long the stroke runs into a first step from below. */
  root: number
}

/**
 * The same shape stood on its end (fix run B, 2026-12-13): the lesson tree at the left of the
 * lesson, its panel and the full-window map. Worked out lying down, then turned.
 */
export function layoutTree(shape: PlanShape, frame: TreeFrame): CurveLayout {
  return lay(
    shape,
    {
      width: frame.height,
      height: frame.width,
      padX: frame.padY,
      padTop: frame.padX,
      padBottom: frame.padX,
      laneGap: frame.laneGap,
      minRise: frame.sway,
      lead: frame.root
    },
    SWAY,
    frame.stagger,
    (p) => ({ x: p.y, y: frame.height - p.x })
  )
}

function lay(
  shape: PlanShape,
  frame: CurveFrame,
  line: Profile,
  stagger: number,
  turn: (p: Point) => Point
): CurveLayout {
  const inner = Math.max(1, frame.width - 2 * frame.padX)
  const tall = Math.max(1, frame.height - frame.padTop - frame.padBottom)
  const gap =
    shape.lanes > 1
      ? Math.min(frame.laneGap, Math.max(0, tall - frame.minRise) / (shape.lanes - 1))
      : 0
  const half = ((shape.lanes - 1) / 2) * gap
  const band = Math.max(0, tall - 2 * half)
  const across = (layer: number): number => (shape.layers > 1 ? layer / (shape.layers - 1) : 0.5)
  const trunk = (u: number): number => frame.padTop + half + band * (1 - line.at(u))
  /** The line's slope in pixels down per pixel across (negative while it climbs). */
  const slope = (u: number): number => (-band * line.steep(u)) / inner

  // Everything is worked out lying down; `turn` puts each point where it is drawn.
  const flat = new Map<string, Point>()
  const us = new Map<string, number>()
  for (const node of shape.nodes) {
    const u = across(node.layer)
    us.set(node.id, u)
    flat.set(node.id, {
      x: frame.padX + inner * u + node.lane * stagger,
      y: trunk(u) + node.lane * gap
    })
  }
  const points = new Map<string, Point>()
  for (const [id, p] of flat) points.set(id, turn(p))

  const strands: Strand[] = []
  // The stroke that runs into each first step: what he already holds.
  const fed = new Set(shape.edges.map((e) => e.to))
  for (const node of shape.nodes) {
    if (fed.has(node.id)) continue
    const to = flat.get(node.id)!
    const m = slope(us.get(node.id)!)
    const from = { x: Math.max(1, to.x - frame.lead), y: 0 }
    from.y = to.y - m * (to.x - from.x)
    const a = turn(from)
    const b = turn(to)
    strands.push({
      from: null,
      to: node.id,
      d: `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}`,
      along: [a, b]
    })
  }
  // Between two steps the stroke leaves and arrives along the line's own slope, so a straight
  // plan is one smooth line and strands part and join without a corner. A stroke that crosses
  // several columns goes through its own place in each.
  for (const e of shape.edges) {
    const stops = [
      { ...flat.get(e.from)!, u: us.get(e.from)! },
      ...e.via.map((v) => {
        const u = across(v.layer)
        return { x: frame.padX + inner * u, y: trunk(u) + v.lane * gap, u }
      }),
      { ...flat.get(e.to)!, u: us.get(e.to)! }
    ]
    const begin = turn({ x: stops[0].x, y: stops[0].y })
    let d = `M${n(begin.x)} ${n(begin.y)}`
    const along: Point[] = [begin]
    for (let s = 1; s < stops.length; s++) {
      const a = stops[s - 1]
      const b = stops[s]
      const third = (b.x - a.x) / 3
      const c1 = { x: a.x + third, y: a.y + slope(a.u) * third }
      const c2 = { x: b.x - third, y: b.y - slope(b.u) * third }
      const [t1, t2, tb] = [turn(c1), turn(c2), turn(b)]
      d += `C${n(t1.x)} ${n(t1.y)} ${n(t2.x)} ${n(t2.y)} ${n(tb.x)} ${n(tb.y)}`
      for (let i = 1; i <= CUTS; i++) {
        const t = i / CUTS
        const k = 1 - t
        along.push(
          turn({
            x: k * k * k * a.x + 3 * k * k * t * c1.x + 3 * k * t * t * c2.x + t * t * t * b.x,
            y: k * k * k * a.y + 3 * k * k * t * c1.y + 3 * k * t * t * c2.y + t * t * t * b.y
          })
        )
      }
    }
    strands.push({ from: e.from, to: e.to, d, along })
  }

  const first = strands.find((s) => s.from === null)
  return {
    points,
    strands,
    start: first?.along[0] ?? turn({ x: frame.padX, y: trunk(0) })
  }
}
