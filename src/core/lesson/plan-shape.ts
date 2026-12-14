/**
 * The shape of a lesson plan (run 2 of the new build, 2026-12-12). A plan is steps that build on
 * each other (`dependsOn`), so it is not always a straight line: ideas can run side by side and
 * join where a later step needs them. This file works out where each step sits (how far along,
 * and in which strand), which steps join which, and which steps are open to go to. Plain numbers
 * with no DOM, so both the small curve in the lesson bar and the large map draw the same shape.
 */
import type { PlanNode } from '../types'

type Step = Pick<PlanNode, 'id' | 'dependsOn'>

export interface ShapeNode {
  id: string
  /** Its place in the plan as written (0-based): the order the tutor walks. */
  index: number
  /** How far along the curve it sits: 0 is the first column. */
  layer: number
  /** Its strand within its column, centred on 0: one step alone is 0, two are -0.5 and 0.5. */
  lane: number
}

export interface ShapeEdge {
  from: string
  to: string
  /**
   * Where the line passes in the columns between its two steps, when they are more than one
   * column apart: it gets a strand of its own there, so it never runs through another step.
   */
  via: Array<{ layer: number; lane: number }>
}

export interface PlanShape {
  nodes: ShapeNode[]
  edges: ShapeEdge[]
  /** How many columns the plan has. */
  layers: number
  /** How many strands its widest column has. */
  lanes: number
}

/**
 * What each step really builds on. Unknown ids and a step naming itself are dropped. A plan in
 * which no step names any other is a plain list (older lessons were saved this way), so each
 * step then builds on the one before it; so does a loose step in a plan with only a few links.
 */
export function builtOn(plan: readonly Step[]): Map<string, string[]> {
  const known = new Set(plan.map((p) => p.id))
  const out = new Map<string, string[]>()
  for (const p of plan)
    out.set(p.id, [...new Set(p.dependsOn.filter((d) => d !== p.id && known.has(d)))])
  // A step that names nothing, after the first, follows the step before it, unless both lead
  // somewhere (a real second start that a later step joins). Otherwise a plan with only a few
  // links stood as many loose starts side by side (seen 2026-12-14).
  const needed = new Set([...out.values()].flat())
  plan.forEach((p, i) => {
    if (!i || out.get(p.id)!.length) return
    const prev = plan[i - 1].id
    if (!needed.has(p.id) || !needed.has(prev)) out.set(p.id, [prev])
  })
  return out
}

/** Where each step of the plan sits, and what joins what. */
export function planShape(plan: readonly Step[]): PlanShape {
  const deps = builtOn(plan)
  const index = new Map(plan.map((p, i) => [p.id, i]))

  // A step sits one column after the last of the steps it builds on. A loop cannot be saved, but
  // an old file might hold one: a step met again while it is being placed counts as a start.
  const layer = new Map<string, number>()
  const placing = new Set<string>()
  const place = (id: string): number => {
    const known = layer.get(id)
    if (known !== undefined) return known
    if (placing.has(id)) return 0
    placing.add(id)
    const at = Math.max(-1, ...deps.get(id)!.map(place)) + 1
    placing.delete(id)
    layer.set(id, at)
    return at
  }
  plan.forEach((p) => place(p.id))

  // A side idea joins the main line just before the step that needs it, not at the far left:
  // each step moves right until it stands one column before the nearest step built on it.
  const next = new Map<string, string[]>()
  for (const p of plan) for (const d of deps.get(p.id)!) next.set(d, [...(next.get(d) ?? []), p.id])
  const byDepth = [...plan].sort((a, b) => layer.get(b.id)! - layer.get(a.id)!)
  for (const p of byDepth) {
    const after = next.get(p.id)
    if (after?.length) layer.set(p.id, Math.min(...after.map((n) => layer.get(n)!)) - 1)
  }

  // Strands. A line between steps more than a column apart gets a place of its own in each
  // column it crosses. Within a column, steps and passing lines stand in the order of what
  // they come from, so lines cross as little as a single pass can manage; ties keep the plan's
  // own order, steps before passing lines.
  interface Place {
    key: string
    from: string[]
    order: number
    passing: boolean
  }
  const layers = Math.max(0, ...layer.values()) + (plan.length ? 1 : 0)
  const rows: Place[][] = Array.from({ length: layers }, () => [])
  const passes = new Map<string, string[]>()
  const comesFrom = new Map<string, string[]>(plan.map((p) => [p.id, []]))
  for (const p of plan)
    for (const d of deps.get(p.id)!) {
      let last = d
      const keys: string[] = []
      for (let l = layer.get(d)! + 1; l < layer.get(p.id)!; l++) {
        const key = `${d}>${p.id}@${l}`
        rows[l].push({ key, from: [last], order: index.get(p.id)!, passing: true })
        keys.push(key)
        last = key
      }
      passes.set(`${d}>${p.id}`, keys)
      comesFrom.get(p.id)!.push(last)
    }
  for (const p of plan)
    rows[layer.get(p.id)!].push({
      key: p.id,
      from: comesFrom.get(p.id)!,
      order: index.get(p.id)!,
      passing: false
    })

  const lane = new Map<string, number>()
  let lanes = plan.length ? 1 : 0
  for (const row of rows) {
    const pull = (place: Place): number => {
      const from = place.from.filter((d) => lane.has(d))
      return from.length ? from.reduce((sum, d) => sum + lane.get(d)!, 0) / from.length : 0
    }
    const pulls = new Map(row.map((place) => [place.key, pull(place)]))
    row.sort(
      (a, b) =>
        pulls.get(a.key)! - pulls.get(b.key)! ||
        Number(a.passing) - Number(b.passing) ||
        a.order - b.order
    )
    row.forEach((place, i) => lane.set(place.key, i - (row.length - 1) / 2))
    lanes = Math.max(lanes, row.length)
  }

  return {
    nodes: plan.map((p, i) => ({
      id: p.id,
      index: i,
      layer: layer.get(p.id)!,
      lane: lane.get(p.id)!
    })),
    edges: plan.flatMap((p) =>
      deps.get(p.id)!.map((from) => ({
        from,
        to: p.id,
        via: passes
          .get(`${from}>${p.id}`)!
          .map((key, i) => ({ layer: layer.get(from)! + 1 + i, lane: lane.get(key)! }))
      }))
    ),
    layers,
    lanes
  }
}

/**
 * The steps he may go to himself: not yet done, not the one he is on, and everything they build
 * on is done. The tutor still leads; these are the ones the map lets him pick.
 */
export function openSteps(plan: readonly PlanNode[]): Set<string> {
  const deps = builtOn(plan)
  const done = new Set(plan.filter((p) => p.status === 'done').map((p) => p.id))
  return new Set(
    plan
      .filter((p) => p.status === 'todo' && deps.get(p.id)!.every((d) => done.has(d)))
      .map((p) => p.id)
  )
}

/** The steps a step still waits for, in plan order (empty once it is open). */
export function waitsFor(plan: readonly PlanNode[], id: string): PlanNode[] {
  const need = new Set(builtOn(plan).get(id) ?? [])
  return plan.filter((p) => need.has(p.id) && p.status !== 'done')
}
