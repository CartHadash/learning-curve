/**
 * Paints the sand fill's three tiles (shared/sand.ts) and keeps them on the page as `--sand-1`,
 * `--sand-2` and `--sand-3`, which the `.sand` classes in base.css use as masks. Painted once at
 * start: the tiles are pictures, so a fill costs nothing while it sits there.
 */
import { SAND_TILE, sandTiles, type Grain } from '../../../shared/sand'

/** The variable each tile is kept in, thin to dense. */
export const SAND_VARS = ['--sand-1', '--sand-2', '--sand-3'] as const

/** Where to draw a grain along one axis: on an edge it is drawn again on the far side, so the tile
 * repeats without a seam. */
const places = (v: number, r: number): number[] =>
  v < r ? [0, SAND_TILE] : v > SAND_TILE - r ? [0, -SAND_TILE] : [0]

/** One tile as a picture, at twice the size for sharp grains; null where there is no canvas. */
export function sandTileUrl(grains: Grain[]): string | null {
  if (typeof CanvasRenderingContext2D !== 'function') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SAND_TILE * 2
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(2, 2)
  for (const g of grains) {
    for (const dx of places(g.x, g.r)) {
      for (const dy of places(g.y, g.r)) {
        ctx.beginPath()
        ctx.arc(g.x + dx, g.y + dy, g.r, 0, 7)
        ctx.fill()
      }
    }
  }
  return `url(${canvas.toDataURL()})`
}

/** Without a canvas the variables stay unset, and a sand fill is simply solid. */
export function paintSandTiles(root: HTMLElement = document.documentElement, amount = 1): void {
  sandTiles(amount).forEach((grains, i) => {
    const url = sandTileUrl(grains)
    if (url) root.style.setProperty(SAND_VARS[i], url)
  })
}
