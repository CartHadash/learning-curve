// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyLook, followLook } from '../../src/renderer/src/look/apply'
import { APPEARANCE_CHANGED } from '../../src/renderer/src/home/useAppearance'
import * as tiles from '../../src/renderer/src/sand/tiles'
import {
  FIRST_OPEN,
  FIRST_OPEN_CHOICE,
  PRESETS,
  SAND_AMOUNTS,
  TEXT_FONTS,
  TITLE_FONTS
} from '../../src/shared/look'

afterEach(() => vi.restoreAllMocks())

describe('the look on the page (new look, batch 3)', () => {
  it('sets the hues, the strength and the fonts every colour and title is worked out from', () => {
    const root = document.createElement('div')
    applyLook(
      { ...FIRST_OPEN_CHOICE, gradient: 'dawn', titleFont: 'golos', textFont: 'literata' },
      root
    )
    const get = (name: string): string => root.style.getPropertyValue(name)
    expect([get('--look-h1'), get('--look-h2'), get('--look-k')]).toEqual(
      [PRESETS.dawn.h1, PRESETS.dawn.h2, PRESETS.dawn.k].map(String)
    )
    expect(get('--font')).toBe(TEXT_FONTS.literata.family)
    expect(get('--font-title')).toBe(TITLE_FONTS.golos.family)
    expect(get('--font-title-weight')).toBe(String(TITLE_FONTS.golos.weight))
    expect(get('--font-key')).toBe(TITLE_FONTS.golos.family)
  })

  it('paints the sand again only when the amount changes', () => {
    const paint = vi.spyOn(tiles, 'paintSandTiles').mockImplementation(() => undefined)
    const root = document.createElement('div')
    applyLook(FIRST_OPEN_CHOICE, root)
    applyLook({ ...FIRST_OPEN_CHOICE, gradient: 'ink' }, root)
    expect(paint).toHaveBeenCalledTimes(1)
    expect(paint).toHaveBeenLastCalledWith(root, SAND_AMOUNTS.normal)
    applyLook({ ...FIRST_OPEN_CHOICE, sand: 'less' }, root)
    expect(paint).toHaveBeenCalledTimes(2)
    expect(paint).toHaveBeenLastCalledWith(root, SAND_AMOUNTS.less)
  })

  it('tells the page the sand amount, for the sand drawn live in a lesson', () => {
    vi.spyOn(tiles, 'paintSandTiles').mockImplementation(() => undefined)
    const root = document.createElement('div')
    applyLook(FIRST_OPEN_CHOICE, root)
    expect(root.style.getPropertyValue('--sand-amount')).toBe(String(SAND_AMOUNTS.normal))
    applyLook({ ...FIRST_OPEN_CHOICE, sand: 'more' }, root)
    expect(root.style.getPropertyValue('--sand-amount')).toBe(String(SAND_AMOUNTS.more))
  })

  it('follows every stored change, and stops when asked', () => {
    const root = document.createElement('div')
    const stop = followLook(root)
    const send = (look: unknown): boolean =>
      window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGED, { detail: { look } }))
    send({ ...FIRST_OPEN_CHOICE, gradient: 'moss' })
    expect(root.style.getPropertyValue('--look-h1')).toBe(String(PRESETS.moss.h1))
    // Something that is not a look is drawn as the first-open one, never as nothing.
    send('junk')
    expect(root.style.getPropertyValue('--look-h1')).toBe(String(FIRST_OPEN.h1))
    expect(root.style.getPropertyValue('--look-flat')).toBe('1')
    stop()
    send({ ...FIRST_OPEN_CHOICE, gradient: 'ink' })
    expect(root.style.getPropertyValue('--look-h1')).toBe(String(FIRST_OPEN.h1))
  })
})
