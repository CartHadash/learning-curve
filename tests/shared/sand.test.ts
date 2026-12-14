import { describe, expect, it } from 'vitest'
import { SAND_DENSITIES, SAND_TILE, sandTiles } from '../../src/shared/sand'
import { openVisual } from '../main/visual-harness'

describe('the sand fill (new look, batch 2)', () => {
  it('has three tiles, thin to dense, with every grain inside its tile', () => {
    const tiles = sandTiles()
    expect(tiles.map((t) => t.length)).toEqual(
      SAND_DENSITIES.map((d) => Math.round(SAND_TILE * SAND_TILE * d))
    )
    expect(tiles[0].length).toBeLessThan(tiles[1].length)
    expect(tiles[1].length).toBeLessThan(tiles[2].length)
    for (const g of tiles.flat()) {
      expect(g.x).toBeGreaterThanOrEqual(0)
      expect(g.x).toBeLessThan(SAND_TILE)
      expect(g.y).toBeGreaterThanOrEqual(0)
      expect(g.y).toBeLessThan(SAND_TILE)
      expect(g.r).toBeGreaterThanOrEqual(0.55)
      expect(g.r).toBeLessThanOrEqual(1.3)
    }
  })

  it('is the same every time, so the sand never jumps between two opens', () => {
    expect(sandTiles()).toEqual(sandTiles())
    expect(sandTiles()[1][0]).toEqual(sandTiles()[1][0])
  })

  it('more or less sand changes how many grains there are, not the recipe', () => {
    const [less, normal, more] = [0.5, 1, 1.5].map((a) => sandTiles(a)[1].length)
    expect(less).toBe(Math.round(normal / 2))
    expect(more).toBe(Math.round(normal * 1.5))
  })

  it('a lesson visual makes its sand from the same recipe as the app', () => {
    const v = openVisual(`visual({ params: {}, compute: () => ({}), draw: () => {} })`)
    const kit = (v.window as unknown as { LC: { sandGrains(amount?: number): unknown } }).LC
    expect(kit.sandGrains()).toEqual(sandTiles())
    expect(kit.sandGrains(0.5)).toEqual(sandTiles(0.5))
  })
})
