// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SAND_TILE, sandTiles } from '../../src/shared/sand'
import { SAND_VARS, paintSandTiles, sandTileUrl } from '../../src/renderer/src/sand/tiles'

afterEach(() => vi.unstubAllGlobals())

/** A stand-in canvas that counts the grains drawn on it. */
function fakeCanvas(): { arcs: Array<[number, number, number]> } {
  const seen = { arcs: [] as Array<[number, number, number]> }
  const ctx = {
    scale: vi.fn(),
    beginPath: vi.fn(),
    fill: vi.fn(),
    arc: (x: number, y: number, r: number) => seen.arcs.push([x, y, r])
  }
  vi.stubGlobal('CanvasRenderingContext2D', class {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA')
  return seen
}

describe('the sand tiles on the page (new look, batch 2)', () => {
  it('with no canvas, leaves the variables alone, so a fill is simply solid', () => {
    const root = document.createElement('div')
    paintSandTiles(root)
    expect(root.getAttribute('style')).toBeNull()
    expect(sandTileUrl(sandTiles()[0])).toBeNull()
  })

  it('keeps one picture per density in --sand-1, --sand-2 and --sand-3', () => {
    fakeCanvas()
    const root = document.createElement('div')
    paintSandTiles(root)
    for (const name of SAND_VARS) {
      expect(root.style.getPropertyValue(name)).toBe('url(data:image/png;base64,AA)')
    }
  })

  it('draws a grain on an edge again on the far side, so the tile repeats without a seam', () => {
    const seen = fakeCanvas()
    sandTileUrl([
      { x: 80, y: 80, r: 1 },
      { x: 0.2, y: 80, r: 1 },
      { x: SAND_TILE - 0.2, y: 0.3, r: 1 }
    ])
    const near = (n: number): number => Math.round(n * 1000) / 1000
    expect(seen.arcs.map((a) => a.map(near))).toEqual([
      [80, 80, 1],
      [0.2, 80, 1],
      [0.2 + SAND_TILE, 80, 1],
      [SAND_TILE - 0.2, 0.3, 1],
      [SAND_TILE - 0.2, 0.3 + SAND_TILE, 1],
      [-0.2, 0.3, 1],
      [-0.2, 0.3 + SAND_TILE, 1]
    ])
  })
})
