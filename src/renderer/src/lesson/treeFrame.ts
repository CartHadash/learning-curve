import type { TreeFrame } from './curveGeometry'

/** The lesson tree's two sizes: at the left of the lesson, and in the plan that opens from it. */
export type TreeSize = 'rail' | 'full'

const SIZES = {
  rail: { row: [38, 60], laneGap: 36, sway: 28, padX: 18, padY: 20, stagger: 12, root: 20 },
  full: { row: [64, 150], laneGap: 104, sway: 70, padX: 48, padY: 50, stagger: 34, root: 44 }
} as const

/** The stroke's width and a ring's radius at each size. */
export const TREE_INK = {
  rail: { stroke: 3.2, ring: 4.2 },
  full: { stroke: 5.4, ring: 7.4 }
} as const

/**
 * The tree's frame for a plan with this many rows and strands, in this much height. A row is
 * as tall as the room allows, between a least and a most, so a short plan is not stretched and
 * a long one is not squeezed flat.
 */
export function treeFrame(
  size: TreeSize,
  shape: { layers: number; lanes: number },
  room: number
): TreeFrame {
  const s = SIZES[size]
  const rows = Math.max(shape.layers - 1, 1)
  const row = Math.min(s.row[1], Math.max(s.row[0], (room - 2 * s.padY) / rows))
  return {
    width: Math.round(2 * s.padX + (shape.lanes - 1) * s.laneGap + s.sway),
    height: Math.round(rows * row + 2 * s.padY),
    padX: s.padX,
    padY: s.padY,
    laneGap: s.laneGap,
    sway: s.sway,
    stagger: s.stagger,
    root: s.root
  }
}
