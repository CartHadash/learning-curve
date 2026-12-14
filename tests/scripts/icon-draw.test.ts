import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  GROUND,
  glassGlyph,
  iconSvg,
  markModule,
  markShape
  // @ts-expect-error: a plain .mjs build script, without type declarations
} from '../../scripts/icon/draw.mjs'

describe('the icon (new look, logo C1: Glass)', () => {
  it('is a glass l on a blue-violet ground, in the macOS icon body', () => {
    const svg: string = iconSvg({ heavy: false })
    expect(svg).toContain('width="824"')
    expect(svg).toContain('rx="186"')
    // The ground runs from violet-blue to deep blue: oklch(0.52 0.15 282) to oklch(0.3 0.12 256).
    expect(GROUND).toEqual(['#5e59bb', '#002a68'])
    expect(svg).toContain(`stop-color="${GROUND[0]}"`)
    expect(svg).toContain(`stop-color="${GROUND[1]}"`)
    expect(svg).not.toContain('#2f4a6d')
  })

  it('draws the letter as one even line with round ends: a stem that turns into a foot', () => {
    const svg: string = iconSvg({ heavy: false })
    expect(svg).toMatch(
      /<path d="M388 292 V598 Q388 728 518 728" fill="none" stroke="url\(#glass\)" stroke-width="94" stroke-linecap="round" stroke-linejoin="round"\/>/
    )
  })

  it('is glass: light on its upper left edge, a shade on its lower right, a soft shadow under it', () => {
    const glyph: string = glassGlyph({ heavy: false })
    expect(glyph).toMatch(/stroke="#fff" stroke-width="12"[^>]*transform="translate\(-24 -24\)"/)
    expect(glyph).toMatch(/stroke="#7d68e6"[^>]*transform="translate\(24 24\)"/)
    expect(glyph).toContain('filter="url(#lift)"')
    expect(iconSvg({ heavy: false })).toMatch(/<filter id="lift"[^>]*><feDropShadow/)
  })

  it('has a glass bead for its dot: a lit violet sphere with a glint and a pale rim', () => {
    const svg: string = iconSvg({ heavy: false })
    expect(svg).toMatch(/<circle cx="676" cy="714" r="58" fill="url\(#bead\)"\/>/)
    expect(svg).toMatch(/<radialGradient id="bead"[^>]*>.*#a78bfa/)
    expect(svg).toMatch(/<ellipse[^>]*fill="#fff" opacity="0.9"/)
    expect(svg).toMatch(/<circle cx="676" cy="714" r="55" fill="none" stroke="#fff"/)
  })

  it('has a heavier letter and a bigger bead for 16 and 32 px', () => {
    const small: string = iconSvg({ heavy: true })
    expect(small).toMatch(/stroke="url\(#glass\)" stroke-width="126"/)
    expect(small).toMatch(/<circle cx="676" cy="714" r="78" fill="url\(#bead\)"\/>/)
  })

  it('comes out the same every time', () => {
    expect(iconSvg({ heavy: false })).toBe(iconSvg({ heavy: false }))
    expect(markShape()).toEqual(markShape())
  })

  it('can sit in a page beside other drawings: its gradients take a name of their own', () => {
    const glyph: string = glassGlyph({ heavy: true, ids: 'opening-' })
    expect(glyph).toContain('url(#opening-glass)')
    expect(glyph).toContain('url(#opening-bead)')
    expect(glyph).toContain('url(#opening-lift)')
  })
})

describe('the sidebar mark', () => {
  it('is flat: the heavy letter as one line and its dot, in a square box that holds both', () => {
    const m = markShape()
    expect(m.path).toBe('M388 292 V598 Q388 728 518 728')
    expect(m.width).toBe(126)
    expect(m.dot).toEqual({ cx: 676, cy: 714, r: 78 })
    const [left, top, side, height] = m.viewBox.split(' ').map(Number)
    expect(side).toBe(height)
    // Nothing is cut off: the line's round ends and the dot are inside the box.
    expect(left).toBeLessThanOrEqual(388 - 63)
    expect(top).toBeLessThanOrEqual(292 - 63)
    expect(left + side).toBeGreaterThanOrEqual(676 + 78)
    expect(top + side).toBeGreaterThanOrEqual(728 + 63)
  })

  it('is regenerated whenever the drawing changes (npm run icon)', () => {
    const committed = readFileSync(
      join(__dirname, '../../src/renderer/src/components/appMarkShape.ts'),
      'utf8'
    )
    expect(markModule()).toBe(committed)
  })
})
