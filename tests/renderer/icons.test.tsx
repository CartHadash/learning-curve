// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { Glyph } from '../../src/renderer/src/components/icons'
import { GLYPH_NAMES, personaGlyph } from '../../src/renderer/src/components/glyphShapes'
import { BUILT_IN_PERSONA_IDS } from '../../src/core/personas/persona'

/** Plain actions and things are line only; every place and person carries the dot. */
const ACTIONS = ['attach', 'send', 'close', 'expand', 'visual', 'more', 'copy', 'check', 'flag']

describe('the app icons: a line and one dot (start screen build 2026-12-12)', () => {
  it('every place and person has exactly one dot, and an action has none', () => {
    for (const name of GLYPH_NAMES) {
      const { container, unmount } = render(<Glyph name={name} />)
      const dots = container.querySelectorAll('.ic-dot')
      expect(dots.length, name).toBe(ACTIONS.includes(name) ? 0 : 1)
      unmount()
    }
  })

  it('is drawn on the 16 grid with a 1.5 round line, and is decoration to a screen reader', () => {
    const { container } = render(<Glyph name="learn" size={20} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('viewBox')).toBe('0 0 16 16')
    expect(svg.getAttribute('stroke-width')).toBe('1.5')
    expect(svg.getAttribute('stroke-linecap')).toBe('round')
    expect(svg.getAttribute('width')).toBe('20')
    expect(svg.getAttribute('aria-hidden')).toBe('true')
  })

  it('lights its dot only when it is on', () => {
    const off = render(<Glyph name="graph" />).container.querySelector('svg')!
    expect(off.hasAttribute('data-on')).toBe(false)
    const on = render(<Glyph name="graph" on />).container.querySelector('svg')!
    expect(on.hasAttribute('data-on')).toBe(true)
  })

  it('every built-in persona has its own icon, and one of his own files gets the voice', () => {
    const icons = BUILT_IN_PERSONA_IDS.map(personaGlyph)
    expect(new Set(icons).size).toBe(BUILT_IN_PERSONA_IDS.length)
    expect(icons).not.toContain('persona-own')
    expect(personaGlyph('file:mine.md')).toBe('persona-own')
    // A name every object has is not an icon.
    expect(personaGlyph('constructor')).toBe('persona-own')
  })
})
