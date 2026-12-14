/**
 * The graph view's look and physics settings. Display values are multipliers of the original
 * look (1 = as before); physics values are the free (graph view) layout's own force numbers.
 * Every slider moves along a fixed ladder of 11 steps with today's value in the middle.
 *
 * Since 2026-12-06 (his pick) the View panel shows only Group by, Background colours, Area names,
 * Name size and Spacing; every other field stays in the shape but always reads as its default.
 */
export interface GraphViewSettings {
  nodeSize: number
  edgeWidth: number
  arrowSize: number
  labelSize: number
  /** Zoom level `k` below which idea names give way to area names. */
  labelsUntil: number
  regions: boolean
  spread: number
  softness: number
  strength: number
  areaNames: boolean
  areaNameSize: number
  groupBy: 'area' | 'lesson'
  repulsion: number
  linkPull: number
  linkLength: number
  centrePull: number
  groupPull: number
  friction: number
  /** Scales the whole free layout: link length by this, push apart by its square. */
  spacing: number
}

export type SliderKey = Exclude<keyof GraphViewSettings, 'regions' | 'areaNames' | 'groupBy'>

export const LADDERS: Record<SliderKey, readonly number[]> = {
  nodeSize: [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5, 1.75, 2, 2.5],
  edgeWidth: [0.25, 0.4, 0.5, 0.65, 0.8, 1, 1.5, 2, 2.5, 3, 4],
  arrowSize: [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5, 1.75, 2, 2.5],
  labelSize: [0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75],
  labelsUntil: [0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75, 1, 1.25, 1.5],
  spread: [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.6, 1.8, 2],
  softness: [0.4, 0.5, 0.6, 0.7, 0.85, 1, 1.2, 1.4, 1.6, 1.8, 2],
  strength: [0, 0.25, 0.4, 0.55, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5],
  areaNameSize: [0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2],
  repulsion: [-60, -90, -120, -150, -185, -220, -280, -340, -420, -520, -640],
  linkPull: [0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1, 1.2, 1.4, 1.7, 2],
  linkLength: [25, 30, 38, 45, 52, 60, 75, 90, 110, 135, 160],
  // Today's free layout pulls towards the middle at 0.08, not the 0.06 the table assumed.
  centrePull: [0.02, 0.03, 0.04, 0.05, 0.065, 0.08, 0.1, 0.13, 0.17, 0.22, 0.3],
  groupPull: [0, 0.03, 0.06, 0.09, 0.11, 0.14, 0.18, 0.23, 0.3, 0.4, 0.5],
  friction: [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
  spacing: [0.6, 0.7, 0.75, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2]
}

/** The sliders the View panel still shows; the rest always read as their defaults. */
export type ShownSlider = Extract<SliderKey, 'labelSize' | 'spacing'>
export const SHOWN_SLIDERS: readonly ShownSlider[] = ['labelSize', 'spacing']

export const DEFAULT_VIEW: GraphViewSettings = {
  nodeSize: 1,
  edgeWidth: 1,
  arrowSize: 1,
  labelSize: 1,
  labelsUntil: 0.5,
  regions: true,
  spread: 1,
  softness: 1,
  strength: 1,
  areaNames: true,
  areaNameSize: 1,
  groupBy: 'area',
  repulsion: -220,
  linkPull: 0.9,
  linkLength: 60,
  centrePull: 0.08,
  groupPull: 0.14,
  friction: 0.4,
  spacing: 1
}

/** The ladder step nearest to `value`; a non-number gives the default. */
export function snapTo(key: SliderKey, value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_VIEW[key]
  let best = LADDERS[key][0]
  for (const s of LADDERS[key]) if (Math.abs(s - value) < Math.abs(best - value)) best = s
  return best
}

/** Reads stored settings, field by field: anything missing or invalid falls back to its default. */
export function parseViewSettings(text: string | null): GraphViewSettings {
  const out: GraphViewSettings = { ...DEFAULT_VIEW }
  if (!text) return out
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return out
  }
  if (!raw || typeof raw !== 'object') return out
  const o = raw as Record<string, unknown>
  for (const k of SHOWN_SLIDERS)
    if (typeof o[k] === 'number' && Number.isFinite(o[k])) out[k] = snapTo(k, o[k])
  if (typeof o.regions === 'boolean') out.regions = o.regions
  if (typeof o.areaNames === 'boolean') out.areaNames = o.areaNames
  if (o.groupBy === 'area' || o.groupBy === 'lesson') out.groupBy = o.groupBy
  return out
}

/** The free layout's force numbers, with Spacing applied (see `spacing`). */
export function layoutPhysics(v: GraphViewSettings): {
  repulsion: number
  linkPull: number
  linkLength: number
  centrePull: number
  groupPull: number
  friction: number
} {
  // Repulsion pushes with about strength / distance and links pull like springs, so scaling every
  // distance by s keeps the same balance only if the push grows by s squared.
  return {
    repulsion: v.repulsion * v.spacing * v.spacing,
    linkPull: v.linkPull,
    linkLength: v.linkLength * v.spacing,
    centrePull: v.centrePull,
    groupPull: v.groupPull,
    friction: v.friction
  }
}
