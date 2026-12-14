import { describe, expect, it } from 'vitest'
import { placeMenu } from '../../src/renderer/src/components/menu/placement'

const view = { w: 1000, h: 800 }
describe('placeMenu', () => {
  it('opens below, aligned to the pill', () => {
    expect(
      placeMenu({ left: 100, top: 100, width: 80, height: 26 }, { w: 240, h: 200 }, view, 'below')
    ).toEqual({
      x: 100,
      y: 132,
      side: 'below',
      originX: 40
    })
  })
  it('opens above when asked', () => {
    const p = placeMenu(
      { left: 100, top: 500, width: 80, height: 26 },
      { w: 240, h: 200 },
      view,
      'above'
    )
    expect(p).toMatchObject({ y: 294, side: 'above' })
  })
  it('flips above when there is no room below', () => {
    expect(
      placeMenu({ left: 100, top: 700, width: 80, height: 26 }, { w: 240, h: 200 }, view, 'below')
        .side
    ).toBe('above')
  })
  it('flips below when there is no room above', () => {
    expect(
      placeMenu({ left: 100, top: 40, width: 80, height: 26 }, { w: 240, h: 200 }, view, 'above')
        .side
    ).toBe('below')
  })
  it('shifts left to stay on screen and keeps the origin over the pill', () => {
    const p = placeMenu(
      { left: 900, top: 100, width: 80, height: 26 },
      { w: 240, h: 200 },
      view,
      'below'
    )
    expect(p.x).toBe(752)
    expect(p.originX).toBe(188)
  })
})
