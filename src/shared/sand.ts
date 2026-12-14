/**
 * The sand fill (new look design 2026-12-10, "Shared parts"): a square tile of grains that repeats,
 * used as a mask, so any box can be filled with sand in its own colour. Three tiles, thin to
 * dense. This is the recipe only: the app paints it in sand/tiles.ts, and the visual kit repeats
 * it in core.js for the pages it builds (a test keeps the two the same).
 */

/** The tile's side, in CSS px. */
export const SAND_TILE = 160
/** Grains per square px in tiles 1, 2 and 3. */
export const SAND_DENSITIES = [0.03, 0.085, 0.2] as const
/** Where the grains' pseudo-random run starts, so every tile is the same on every Mac. */
export const SAND_SEED = 11

export interface Grain {
  x: number
  y: number
  r: number
}

/** The grains of the three tiles. `amount` scales how many there are (1 is normal). */
export function sandTiles(amount = 1): Grain[][] {
  let seed = SAND_SEED
  // Park and Miller's generator: small, and the same everywhere.
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  return SAND_DENSITIES.map((density) => {
    const grains: Grain[] = []
    const n = Math.round(SAND_TILE * SAND_TILE * density * amount)
    for (let i = 0; i < n; i++) {
      const x = rnd() * SAND_TILE
      const y = rnd() * SAND_TILE
      grains.push({ x, y, r: 0.55 + rnd() * 0.75 })
    }
    return grains
  })
}
