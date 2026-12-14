import { describe, expect, it } from 'vitest'
import { diagramTokens, mermaidConfig } from '../../src/renderer/src/lesson/mermaid-theme'
import { PRESETS } from '../../src/shared/look'

describe('mermaidConfig', () => {
  it('is strict, never auto-starts, and takes its colours and font from the app tokens', () => {
    const c = mermaidConfig({
      text: '#22201c',
      muted: '#5e594f',
      line: '#cccccc',
      field: '#f5efe3',
      accent: '#3d5a7a',
      font: 'IBM Plex Sans'
    })
    expect(c.securityLevel).toBe('strict')
    expect(c.startOnLoad).toBe(false)
    expect(c.theme).toBe('base')
    expect(c.fontFamily).toContain('IBM Plex Sans')
    expect(c.themeVariables).toMatchObject({
      primaryTextColor: '#22201c',
      lineColor: '#5e594f',
      primaryColor: '#f5efe3',
      primaryBorderColor: '#3d5a7a'
    })
  })
})

describe('diagramTokens (new look)', () => {
  it('hands Mermaid colours it can read: hex or rgba(), never OKLCH', () => {
    for (const look of Object.values(PRESETS))
      for (const scheme of ['light', 'dark'] as const) {
        const t = diagramTokens(look, scheme, 'Golos Text Variable')
        for (const colour of [t.text, t.muted, t.field, t.accent])
          expect(colour).toMatch(/^#[0-9a-f]{6}$/)
        expect(t.line).toMatch(/^(#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\))$/)
        expect(t.font).toBe('Golos Text Variable')
      }
  })

  it('follows the look: dark text in light, pale text in dark', () => {
    const light = diagramTokens(PRESETS.ink, 'light', 'x')
    const dark = diagramTokens(PRESETS.ink, 'dark', 'x')
    expect(parseInt(light.text.slice(1, 3), 16)).toBeLessThan(80)
    expect(parseInt(dark.text.slice(1, 3), 16)).toBeGreaterThan(200)
  })
})
