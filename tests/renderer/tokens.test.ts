import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FIRST_OPEN,
  PRESETS,
  contrast,
  groundAt,
  hex,
  lookCss,
  resolveLook,
  type Scheme
} from '../../src/shared/look'

const SRC = join(__dirname, '../../src/renderer/src')
const tokens = readFileSync(join(SRC, 'styles/tokens.css'), 'utf8')

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return files(p, ext)
    return ext.test(p) ? [p] : []
  })
}
const allCss = files(SRC, /\.css$/).map((p) => ({ path: p, text: readFileSync(p, 'utf8') }))
/** Properties components set in their inline styles, e.g. style={{ '--tag-colour': c }}. */
const setInCode = new Set(
  files(SRC, /\.tsx?$/).flatMap((p) =>
    [...readFileSync(p, 'utf8').matchAll(/['"](--[\w-]+)['"]/g)].map((m) => m[1])
  )
)

/** The first `:root { … }` (the light look, and everything both looks share). */
const lightBlock = tokens.slice(tokens.indexOf(':root'), tokens.indexOf('@media'))
/** The `:root { … }` inside `@media (prefers-color-scheme: dark)`. */
const darkBlock = tokens.slice(tokens.indexOf('prefers-color-scheme: dark'))

const defined = (css: string): Set<string> =>
  new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
const value = (block: string, name: string): string => {
  const m = block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))
  if (!m) throw new Error(`${name} is not set`)
  return m[1].trim()
}

/**
 * The colours are formulas now (two hues and a strength in, OKLCH out), so a test can't read a
 * hex value off the stylesheet. Instead: the stylesheet must hold exactly what src/shared/look.ts
 * writes, and the same file works out the real colours for the look the app opens with.
 */
const SCHEMES: Scheme[] = ['light', 'dark']
const blockOf = (scheme: Scheme): string => (scheme === 'light' ? lightBlock : darkBlock)

describe('design tokens', () => {
  it('defines every custom property the stylesheets use', () => {
    // Properties some components set for themselves count as defined too.
    const local = new Set([...allCss.flatMap((f) => [...defined(f.text)]), ...setInCode])
    const missing = allCss.flatMap((f) =>
      [...f.text.matchAll(/var\((--[\w-]+)/g)]
        .map((m) => m[1])
        .filter((name) => !local.has(name))
        .map((name) => `${name} in ${f.path.slice(SRC.length + 1)}`)
    )
    expect([...new Set(missing)]).toEqual([])
    // The dark look only overrides what the light one defines.
    const light = defined(lightBlock)
    expect([...defined(darkBlock)].filter((n) => !light.has(n))).toEqual([])
  })

  it('holds the colours and fonts that src/shared/look.ts writes', () => {
    expect(lightBlock).toContain(lookCss().light)
    expect(darkBlock).toContain(lookCss().dark)
  })

  it('keeps text readable in both looks', () => {
    for (const scheme of SCHEMES) {
      const c = resolveLook(FIRST_OPEN, scheme)
      // The page is a gradient: text has to hold at both ends of it and on its flat stand-in.
      for (const ground of [
        c.bg,
        groundAt(FIRST_OPEN, scheme, 0),
        groundAt(FIRST_OPEN, scheme, 1)
      ]) {
        expect(contrast(c.text, ground)).toBeGreaterThanOrEqual(7)
        expect(contrast(c['text-2'], ground)).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(c.muted, c.panel)).toBeGreaterThanOrEqual(4.5)
      // The sidebar's small labels, times and filter are muted text on the sidebar colour.
      expect(contrast(c.muted, c.sidebar)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('uses Golos Text for text, Unbounded for titles and IBM Plex Mono for code', () => {
    expect(value(lightBlock, '--font')).toContain('Golos Text Variable')
    expect(value(lightBlock, '--font-mono')).toContain('IBM Plex Mono')
    expect(value(lightBlock, '--font-title')).toContain('Unbounded Variable')
    // Small capital labels are in the title font.
    expect(value(lightBlock, '--font-key')).toBe(value(lightBlock, '--font-title'))
    // The window loads each of them, so they work offline.
    const main = readFileSync(join(SRC, 'main.tsx'), 'utf8')
    expect(main).toContain("import '@fontsource-variable/golos-text/wght.css'")
    expect(main).toContain("import '@fontsource-variable/unbounded/wght.css'")
    expect(main).toContain("import '@fontsource/ibm-plex-mono/400.css'")
  })

  it('has no trace of Newsreader, the old title font', () => {
    const everything = [
      ...allCss.map((f) => f.text),
      ...files(SRC, /\.tsx?$/).map((p) => readFileSync(p, 'utf8')),
      readFileSync(join(SRC, '../../../package.json'), 'utf8')
    ].join('\n')
    expect(everything).not.toMatch(/newsreader/i)
  })

  it('uses no colour or font from before the redesign, in any stylesheet (new look, batch 8)', () => {
    // Every colour of the old cream and near-black looks (tokens.css at the tag before-new-look).
    const oldHex =
      '151310 1a1815 1d1a17 211e1a 23803a 24211c 2b2620 2f4a6d 34302a 3fb950 433e36 514a40 5c4306 ' +
      '655e53 6e665a 918878 a0978a b8322c c2b9ab c9a65a cdc3b0 e0d8c9 e0d8ca e6dfd2 e8c77a ebe5d9 ' +
      'ede7dc f0605a f0e6c8 f3efe6 f6f2ea faf7f0 fcfaf5 b4433a'
    const oldRgb = [
      '120, 90, 20',
      '184, 50, 44',
      '200, 160, 80',
      '240, 96, 90',
      '255, 240, 220',
      '35, 128, 58',
      '47, 74, 109',
      '60, 45, 25',
      '63, 185, 80',
      '43, 38, 32',
      '250, 247, 240',
      '8, 7, 6'
    ]
    const kit = readFileSync(join(SRC, '../../visual-kit/kit.css'), 'utf8')
    const sheets = [...allCss, { path: 'src/visual-kit/kit.css', text: kit }]
    const found: string[] = []
    for (const { path, text } of sheets) {
      const name = path.split('/src/').pop()
      for (const h of oldHex.split(' '))
        if (new RegExp(`#${h}\\b`, 'i').test(text)) found.push(`${name}: #${h}`)
      for (const rgb of oldRgb) if (text.includes(rgb)) found.push(`${name}: rgb ${rgb}`)
      // Newsreader and its stand-ins are gone. IBM Plex Sans and Literata are still fonts the
      // learner can pick, so the kit declares them; an app stylesheet naming one would go round
      // his choice.
      const gone = ['Newsreader', 'Iowan Old Style', 'Georgia']
      const fonts = path.endsWith('kit.css') ? gone : [...gone, 'IBM Plex Sans', 'Literata']
      for (const font of fonts) if (text.includes(font)) found.push(`${name}: ${font}`)
    }
    expect(found).toEqual([])
  })

  it('writes no colour the old way: outside the look, no hex, rgb() or hsl() colour', () => {
    // The old looks were written in hex and rgba(). Now a colour is a token, made from tokens,
    // or OKLCH. The plain ones left are white paper (a scanned page, print) and black as a mask.
    const found: string[] = []
    for (const { path, text } of allCss) {
      const bare = text.replace(/\/\*[\s\S]*?\*\//g, '')
      for (const m of bare.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\([^()]*\)/gi))
        if (!/^#(fff|000)$/i.test(m[0])) found.push(`${path.split('/src/').pop()}: ${m[0]}`)
    }
    expect(found).toEqual([])
  })

  it('has no coloured stripe down the side of a card, a row or a note', () => {
    // A border at the side is a hairline, or one of the two that draw a small chevron.
    const found: string[] = []
    for (const { path, text } of allCss)
      for (const m of text.matchAll(/border-(?:left|right|inline-start|inline-end):\s*([^;]+);/g)) {
        const v = m[1].trim()
        if (/^(0|none|1px\b)/.test(v) || /transparent|currentColor|var\(--muted\)/.test(v)) continue
        found.push(`${path.split('/src/').pop()}: ${m[0]}`)
      }
    expect(found).toEqual([])
  })

  it('sets every title in the title font with the weight, spacing and size that go with it', () => {
    // Unbounded is far wider than a book serif, so a rule that names the title font must take
    // its weight, letter spacing and size from the font's own settings.
    const bare: string[] = []
    for (const { path, text } of allCss)
      for (const m of text.matchAll(
        /([^{}]+)\{([^{}]*font-family:\s*var\(--font-title\)[^{}]*)\}/g
      )) {
        const body = m[2]
        const ok =
          /font-weight:\s*var\(--font-title-weight\)/.test(body) &&
          /letter-spacing:\s*var\(--font-title-tracking\)/.test(body) &&
          (!/font-size:/.test(body) || /font-size:[^;]*var\(--font-title-scale\)/.test(body))
        if (!ok) bare.push(`${path.slice(SRC.length + 1)}: ${m[1].trim()}`)
      }
    expect(bare).toEqual([])
    expect(Number(value(lightBlock, '--font-title-weight'))).toBeGreaterThanOrEqual(500)
    expect(Number(value(lightBlock, '--font-title-scale'))).toBeGreaterThan(0.8)
  })

  it('turns motion off when macOS asks for reduced motion', () => {
    const block = tokens.slice(tokens.indexOf('prefers-reduced-motion: reduce'))
    expect(block).not.toBe('')
    expect(block).toMatch(/--dur-1:\s*0ms/)
    expect(block).toMatch(/--dur-2:\s*0ms/)
    // Nothing else in the app animates on its own clock.
    const raw = allCss.flatMap((f) =>
      [...f.text.matchAll(/(?:transition|animation)[^;]*\b\d+m?s\b[^;]*;/g)]
        .map((m) => m[0])
        .filter((d) => !/infinite/.test(d))
        .map((d) => `${f.path.slice(SRC.length + 1)}: ${d}`)
    )
    expect(raw).toEqual([])
  })

  it('the dark look sets every colour the light look sets', () => {
    // Fonts, sizes, radii, timings and springs are shared; every colour and shadow must have a dark twin.
    // The learner's hues and strength (--look-…) are set once and feed both looks.
    const shared = /^--(font|radius|dur|ease|spring|look)/
    const light = [...defined(lightBlock)].filter((n) => !shared.test(n))
    const dark = defined(darkBlock.slice(0, darkBlock.indexOf('prefers-reduced-motion')))
    expect(light.filter((n) => !dark.has(n))).toEqual([])
  })

  it('a control that drops its focus outline shows another ring instead', () => {
    // Each rule for :focus or :focus-visible that removes the outline must set a visible one
    // of its own (an outline or a box-shadow); a border colour alone is too faint to notice.
    const bare: string[] = []
    for (const { path, text } of allCss)
      for (const m of text.matchAll(/([^{}]*:focus[^{]*)\{([^}]*)\}/g)) {
        const body = m[2]
        if (!/outline\s*:\s*(none|0)\b/.test(body)) continue
        if (/box-shadow\s*:/.test(body) || /outline\s*:\s*\d+px/.test(body)) continue
        bare.push(`${path.split('/src/').pop()}: ${m[1].trim()}`)
      }
    expect(bare).toEqual([])
  })

  it('uses the gradient ground between two hues, in light and dark', () => {
    // The formulas: lightness is the app's, hue and strength are the learner's.
    expect(value(lightBlock, '--g1')).toBe('oklch(0.962 var(--look-c1) var(--look-h1))')
    expect(value(lightBlock, '--g2')).toBe('oklch(0.928 var(--look-c2) var(--look-h2))')
    expect(value(lightBlock, '--text')).toBe('oklch(0.26 0.06 var(--look-h1))')
    expect(value(darkBlock, '--g1')).toBe('oklch(0.225 calc(var(--look-c1) * 0.9) var(--look-h1))')
    expect(value(darkBlock, '--g2')).toBe('oklch(0.165 var(--look-c2) var(--look-h2))')
    expect(value(darkBlock, '--text')).toBe('oklch(0.95 0.012 var(--look-h1))')
    // --look-flat (1 for the plain look) pulls both ends to the ground's one middle colour.
    expect(value(lightBlock, '--look-ground')).toBe(
      'linear-gradient(158deg in oklch, var(--look-ground-1), var(--look-ground-2))'
    )
    expect(value(lightBlock, '--look-ground-1')).toBe(
      'color-mix(in oklch, var(--bg) calc(var(--look-flat) * 100%), var(--g1))'
    )
    expect(value(lightBlock, '--look-flat')).toBe('1')
    // The page paints it.
    const base = readFileSync(join(SRC, 'styles/base.css'), 'utf8')
    const body = base.slice(base.indexOf('\nbody {'), base.indexOf('}', base.indexOf('\nbody {')))
    expect(body).toMatch(/background:\s*var\(--look-ground\)/)
    // The app opens plain (his decision, 2026-12-13): the violet dot's hue and no strength.
    expect(FIRST_OPEN).toEqual({ h1: 293, h2: 293, k: 0 })
    // Shore (sand running into shallow water, his pick on 2026-12-11) stays a choice; these are
    // its colours as the screen shows them.
    const light = resolveLook(PRESETS.shore, 'light')
    const dark = resolveLook(PRESETS.shore, 'dark')
    expect([hex(light.g1), hex(light.g2), hex(light.sheet), hex(light.text)]).toEqual([
      '#fff0cf',
      '#b4f3ff',
      '#fff8ed',
      '#332000'
    ])
    expect([hex(dark.g1), hex(dark.g2), hex(dark.text)]).toEqual(['#261902', '#001420', '#f3eee6'])
  })

  it('bars that stay put while the page scrolls paint the same ground as the page', () => {
    // A flat colour would show as a patch against a gradient, so they use the ground at the
    // window's size, lined up with the window (the page has the whole window since fix run B).
    expect(value(lightBlock, '--look-ground-top')).toBe(
      'var(--look-ground) center top / 100vw 100vh no-repeat'
    )
    expect(value(lightBlock, '--look-ground-foot')).toBe(
      'var(--look-ground) center bottom / 100vw 100vh no-repeat'
    )
    const lesson = readFileSync(join(SRC, 'styles/lesson.css'), 'utf8')
    const rule = (selector: string): string =>
      lesson.slice(lesson.indexOf(selector), lesson.indexOf('}', lesson.indexOf(selector)))
    expect(rule('.lesson-steps .lesson-header {')).toMatch(/background:\s*var\(--look-ground-top\)/)
    // The message box is pinned to the window's bottom, so its ground is fixed to the window.
    expect(rule('\n.composer {')).toMatch(/background:\s*var\(--look-ground\)[^;]*fixed/)
  })

  it('defines the motion tokens', () => {
    const motion: Record<string, string> = {
      '--dur-hover': '150ms',
      '--dur-pop-in': '200ms',
      '--dur-pop-out': '150ms',
      '--dur-page-in': '200ms',
      '--dur-page-out': '120ms',
      '--dur-side-in': '250ms',
      '--dur-side-out': '150ms',
      '--dur-fold': '280ms',
      '--ease-out': 'cubic-bezier(0.2, 0.7, 0.2, 1)'
    }
    for (const [name, v] of Object.entries(motion)) expect(value(lightBlock, name)).toBe(v)
  })

  it("home's small keys (Continue, Review, Next due) are readable", () => {
    const base = readFileSync(join(SRC, 'styles/base.css'), 'utf8')
    const block = base.slice(
      base.indexOf('.home-key {'),
      base.indexOf('}', base.indexOf('.home-key {'))
    )
    expect(block).toMatch(/color:\s*var\(--muted\)/)
    for (const scheme of SCHEMES) {
      expect(value(blockOf(scheme), '--muted')).toBeTruthy()
      const c = resolveLook(FIRST_OPEN, scheme)
      for (const ground of [c.bg, groundAt(FIRST_OPEN, scheme, 0), groundAt(FIRST_OPEN, scheme, 1)])
        expect(contrast(c.muted, ground)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('sets how strong the graph glows are in both looks', () => {
    expect(Number(value(lightBlock, '--glow-strength'))).toBeGreaterThan(0.15)
    expect(Number(value(darkBlock, '--glow-strength'))).toBeGreaterThan(0.15)
  })

  it('graph dots are darkened in the light look so they stand out from the paper', () => {
    const graph = readFileSync(join(SRC, 'graph/graph.css'), 'utf8')
    const rule = (start: string): string =>
      graph.slice(graph.indexOf(start), graph.indexOf('}', graph.indexOf(start)))
    // One darkened colour for all of a pebble's shapes (new look, batch 6).
    const pebble = rule('.graph-pebble {')
    expect(pebble).toMatch(/--pebble:\s*color-mix\(in oklab, var\(--dot\b/)
    expect(pebble).toContain('var(--dot-mix)')
    expect(rule('.graph-dot {')).toMatch(/fill:\s*var\(--pebble\)/)
    // A fading idea is no longer faint: its dotted ring is the full colour.
    const fading = rule(".graph-dot[data-status='dim'] {")
    expect(fading).toMatch(/stroke:\s*var\(--pebble\)/)
    expect(fading).not.toMatch(/opacity/)
    expect(value(lightBlock, '--dot-mix')).toBe('65%')
    expect(value(darkBlock, '--dot-mix')).toBe('100%')
  })
})

describe('titles in Russian (new look)', () => {
  it('needs no font of its own: the title font has Cyrillic, so no stylesheet swaps it', () => {
    for (const { text } of allCss)
      expect(text).not.toMatch(/\[lang=['"]?ru['"]?\][^{]*\{[^}]*--font/)
    const cyrillic = join(
      SRC,
      '../../../node_modules/@fontsource-variable/unbounded/files/unbounded-cyrillic-wght-normal.woff2'
    )
    expect(statSync(cyrillic).size).toBeGreaterThan(1000)
  })
})
