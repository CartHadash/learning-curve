import { FIRST_OPEN, cssRgb, resolveLook, type Look, type Scheme } from '../../../shared/look'

/**
 * Mermaid's settings, built from the app's own colour tokens so diagrams match the day and night
 * looks. Kept separate from the renderer (and free of Mermaid imports) so it can be unit-tested.
 */
export interface DiagramTokens {
  text: string
  muted: string
  line: string
  field: string
  accent: string
  font: string
}

export interface MermaidSettings {
  startOnLoad: false
  securityLevel: 'strict'
  suppressErrorRendering: true
  theme: 'base'
  fontFamily: string
  themeVariables: Record<string, string>
}

export function mermaidConfig(t: DiagramTokens): MermaidSettings {
  return {
    startOnLoad: false,
    // strict: no clicks, no scripts and no raw HTML inside diagrams Claude writes.
    securityLevel: 'strict',
    // A diagram that cannot be read throws; Mermaid must not draw its own error picture.
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily: `${t.font}, serif`,
    themeVariables: {
      background: 'transparent',
      fontFamily: `${t.font}, serif`,
      fontSize: '17px',
      primaryColor: t.field,
      primaryTextColor: t.text,
      primaryBorderColor: t.accent,
      secondaryColor: t.field,
      secondaryTextColor: t.text,
      secondaryBorderColor: t.line,
      tertiaryColor: t.field,
      tertiaryTextColor: t.text,
      tertiaryBorderColor: t.line,
      lineColor: t.muted,
      textColor: t.text,
      mainBkg: t.field,
      nodeBorder: t.accent,
      clusterBkg: 'transparent',
      clusterBorder: t.line,
      edgeLabelBackground: t.field,
      titleColor: t.text
    }
  }
}

/**
 * The diagram's colours for one look. Mermaid shades colours with its own maths, which reads hex
 * and rgba() but not the OKLCH the stylesheet is written in, so the colours are worked out here
 * from the same formulas (src/shared/look.ts).
 */
export function diagramTokens(look: Look, scheme: Scheme, font: string): DiagramTokens {
  const c = resolveLook(look, scheme)
  return {
    text: cssRgb(c.text),
    muted: cssRgb(c.muted),
    line: cssRgb(c['line-strong']),
    // Mermaid needs opaque colours to compute shades, so use the solid fill in both looks.
    field: cssRgb(c['diagram-fill']),
    accent: cssRgb(c.accent),
    font
  }
}

/** Reads the look now showing from the page (it changes with macOS Appearance and Settings). */
export function readTokens(): DiagramTokens {
  const css = getComputedStyle(document.documentElement)
  const n = (name: string, fallback: number): number => {
    const v = parseFloat(css.getPropertyValue(name))
    return Number.isFinite(v) ? v : fallback
  }
  const look: Look = {
    h1: n('--look-h1', FIRST_OPEN.h1),
    h2: n('--look-h2', FIRST_OPEN.h2),
    k: n('--look-k', FIRST_OPEN.k)
  }
  const dark =
    typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
  return diagramTokens(
    look,
    dark ? 'dark' : 'light',
    css.getPropertyValue('--font').trim() || 'Golos Text Variable'
  )
}
