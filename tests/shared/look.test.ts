import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  COLOUR_NAMES,
  FIRST_OPEN,
  FIRST_OPEN_CHOICE,
  FIRST_OPEN_FONTS,
  HUE_NAMES,
  KIT_COLOURS,
  PRESETS,
  PRESET_IDS,
  SAND_AMOUNTS,
  TEXT_FONTS,
  TITLE_FONTS,
  choiceVars,
  contrast,
  cssRgb,
  fontVars,
  groundAt,
  hex,
  hueName,
  kitCss,
  kitLook,
  lookCss,
  lookOf,
  oklchToRgb,
  over,
  readLook,
  readLookChoice,
  resolveLook,
  writeBetween,
  type Look,
  type Rgba,
  type Scheme
} from '../../src/shared/look'

const ROOT = join(__dirname, '../..')
const tokens = readFileSync(join(ROOT, 'src/renderer/src/styles/tokens.css'), 'utf8')
const kit = readFileSync(join(ROOT, 'src/visual-kit/kit.css'), 'utf8')

const SCHEMES: Scheme[] = ['light', 'dark']

describe('OKLCH to a screen colour', () => {
  it('gives the known colours', () => {
    expect(hex(oklchToRgb(1, 0, 0))).toBe('#ffffff')
    expect(hex(oklchToRgb(0, 0, 0))).toBe('#000000')
    // The subject colours of spec §7, from their published OKLCH values.
    expect(hex(oklchToRgb(0.7090171, 0.1591914, 293.541199))).toBe('#a78bfa')
    expect(hex(oklchToRgb(0.7137432, 0.1433711, 254.624021))).toBe('#60a5fa')
    expect(hex(oklchToRgb(0.6279554, 0.2576833, 29.2338851))).toBe('#ff0000')
  })

  it('clips a colour no screen can show instead of wrapping round', () => {
    const c = oklchToRgb(0.93, 0.3, 235)
    for (const x of [c.r, c.g, c.b]) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(1)
    }
  })

  it('writes see-through colours as rgba() and solid ones as hex', () => {
    expect(cssRgb({ r: 1, g: 0, b: 0, a: 1 })).toBe('#ff0000')
    expect(cssRgb({ r: 1, g: 0, b: 0, a: 0.3 })).toBe('rgba(255, 0, 0, 0.3)')
  })
})

/**
 * Every surface text can sit on, as the screen shows it: the ground along its gradient, the flat
 * ground, the sidebar, and the solid cards and fields.
 */
function surfaces(look: Look, scheme: Scheme): Record<string, Rgba> {
  const c = resolveLook(look, scheme)
  const out: Record<string, Rgba> = {
    bg: c.bg,
    panel: c.panel,
    sheet: c.sheet,
    'sheet-quiet': c['sheet-quiet'],
    field: c.field,
    sidebar: c.sidebar
  }
  for (const t of [0, 0.25, 0.5, 0.75, 1]) out[`ground at ${t}`] = groundAt(look, scheme, t)
  return out
}

/** The pairs that fall short of `least`, named, for one look. Empty when all is well. */
function shortfalls(look: Look, scheme: Scheme): string[] {
  const c = resolveLook(look, scheme)
  const bad: string[] = []
  const check = (what: string, a: Rgba, b: Rgba, least: number): void => {
    const got = contrast(a, b)
    if (got < least)
      bad.push(
        `${scheme} h1=${look.h1} h2=${look.h2} k=${look.k}: ${what} is ${got.toFixed(2)}, needs ${least}`
      )
  }
  for (const [where, surface] of Object.entries(surfaces(look, scheme))) {
    // Body text gets the stricter AAA; every other text colour gets AA.
    check(`text on ${where}`, c.text, surface, 7)
    for (const name of ['text-2', 'muted', 'accent', 'success', 'danger'] as const)
      check(`${name} on ${where}`, c[name], surface, 4.5)
  }
  // Solid buttons: their label on their fill.
  check('accent-ink on accent', c['accent-ink'], c.accent, 4.5)
  check('ink-text on ink', c['ink-text'], c.ink, 7)
  // Tinted rows and notes sit on a card: text on the tint over the card.
  for (const tint of ['accent-soft', 'success-soft', 'danger-soft'] as const)
    check(`text on ${tint}`, c.text, over(c[tint], c.sheet), 7)
  check('success on its tint', c.success, over(c['success-soft'], c.sheet), 4.5)
  check('danger on its tint', c.danger, over(c['danger-soft'], c.sheet), 4.5)
  check('warning text on its note', c['warning-text'], over(c['warning-bg'], c.sheet), 4.5)
  // Glass floats over the page (batch 7), so what is behind it changes. Its text must hold over
  // every surface, plain and full of writing: a third of what lies behind taken as ink, which
  // is more than a blurred page of text comes to.
  for (const [where, surface] of Object.entries(surfaces(look, scheme)))
    for (const [state, under] of [
      ['', surface],
      [' full of writing', over({ ...c.text, a: 0.33 }, surface)]
    ] as const)
      for (const glass of ['glass', 'glass-side'] as const) {
        const on = over(c[glass], under)
        check(`text on ${glass} over ${where}${state}`, c.text, on, 7)
        for (const name of ['text-2', 'muted', 'accent', 'success', 'danger'] as const)
          check(`${name} on ${glass} over ${where}${state}`, c[name], on, 4.5)
      }
  return bad
}

describe('text stays readable on any colours (review focus 1)', () => {
  it('keeps AA contrast for every hue pair and strength, in light and dark', () => {
    const bad: string[] = []
    for (const scheme of SCHEMES)
      for (let h1 = 0; h1 < 360; h1 += 15)
        for (let h2 = 0; h2 < 360; h2 += 15)
          for (const k of [0, 0.5, 1]) bad.push(...shortfalls({ h1, h2, k }, scheme))
    // Show the first few by name, and how many there are in all.
    expect({ count: bad.length, first: bad.slice(0, 8) }).toEqual({ count: 0, first: [] })
  })

  it('keeps Shore among the presets, and opens plain: no gradient, the violet dot', () => {
    expect(Object.keys(PRESETS)).toEqual(['paper', 'ink', 'dawn', 'moss', 'dusk', 'shore'])
    // His decision on 2026-12-13: both hues are the dot's and the strength is nothing.
    expect(FIRST_OPEN).toEqual({ h1: 293, h2: 293, k: 0 })
    expect(FIRST_OPEN_CHOICE.gradient).toBe('plain')
    // Plain follows the dot colour, so the dot is the one colour he sets.
    expect(lookOf({ ...FIRST_OPEN_CHOICE, dot: 40 })).toEqual({ h1: 40, h2: 40, k: 0 })
    const flat = (g: 'plain' | 'shore'): string | undefined =>
      Object.fromEntries(choiceVars({ ...FIRST_OPEN_CHOICE, gradient: g }))['--look-flat']
    expect([flat('plain'), flat('shore')]).toEqual(['1', '0'])
    expect(readLookChoice({ gradient: 'plain' }).gradient).toBe('plain')
  })

  it('holds for every preset', () => {
    for (const look of Object.values(PRESETS))
      for (const scheme of SCHEMES) expect(shortfalls(look, scheme)).toEqual([])
  })

  it('keeps the ground light in the light look and dark in the dark one, whatever is picked', () => {
    for (let h = 0; h < 360; h += 15)
      for (const k of [0, 1]) {
        const light = resolveLook({ h1: h, h2: (h + 120) % 360, k }, 'light')
        const dark = resolveLook({ h1: h, h2: (h + 120) % 360, k }, 'dark')
        const white: Rgba = { r: 1, g: 1, b: 1, a: 1 }
        const black: Rgba = { r: 0, g: 0, b: 0, a: 1 }
        expect(contrast(light.g2, white)).toBeLessThan(1.5)
        expect(contrast(dark.g1, black)).toBeLessThan(1.5)
      }
  })
})

describe('the look, written into the stylesheets', () => {
  const between = (css: string, name: string): string =>
    css.slice(css.indexOf(`/* ${name}:start */`), css.indexOf(`/* ${name}:end */`))

  it('tokens.css holds the blocks the script writes (run npm run look after a change)', () => {
    const written = lookCss()
    expect(between(tokens, 'look')).toContain(written.light)
    expect(between(tokens, 'look-dark')).toContain(written.dark)
  })

  it('kit.css holds the blocks the script writes (run npm run look after a change)', () => {
    const written = kitCss()
    expect(between(kit, 'look')).toContain(written.light)
    expect(between(kit, 'look-dark')).toContain(written.dark)
  })

  it('writes every colour for light and for dark', () => {
    const { light, dark } = lookCss()
    for (const name of COLOUR_NAMES) {
      expect(light).toContain(`--${name}: `)
      expect(dark).toContain(`--${name}: `)
    }
    // The learner's numbers are set once and shared by both looks.
    expect(light).toContain(`--look-h1: ${FIRST_OPEN.h1};`)
    expect(light).toContain(`--look-h2: ${FIRST_OPEN.h2};`)
    expect(light).toContain(`--look-k: ${FIRST_OPEN.k};`)
    expect(dark).not.toMatch(/^\s*--look-/m)
  })

  it('leaves the learner hue and strength in the CSS, so one choice restyles everything', () => {
    const { light } = lookCss()
    expect(light).toContain('--g1: oklch(0.962 var(--look-c1) var(--look-h1));')
    expect(light).toContain('--g2: oklch(0.928 var(--look-c2) var(--look-h2));')
    expect(light).toContain('--text: oklch(0.26 0.06 var(--look-h1));')
  })

  it('gives a visual only colours the app has', () => {
    for (const name of KIT_COLOURS) expect(COLOUR_NAMES).toContain(name)
    expect(kitCss().light).not.toContain('--font')
  })

  it('replaces only what is between the markers', () => {
    const css = 'a {\n  /* x:start */\n  old\n  /* x:end */\n  keep: 1;\n}\n'
    expect(writeBetween(css, 'x', '  new')).toBe(
      'a {\n  /* x:start */\n  new\n  /* x:end */\n  keep: 1;\n}\n'
    )
    expect(() => writeBetween(css, 'y', '')).toThrow(/no y markers/)
  })
})

describe('fonts', () => {
  it('opens with Unbounded titles and Golos Text', () => {
    const vars = Object.fromEntries(fontVars(FIRST_OPEN_FONTS.title, FIRST_OPEN_FONTS.text))
    expect(vars['font-title']).toContain('Unbounded')
    expect(vars['font']).toContain('Golos Text')
    expect(vars['font-mono']).toContain('IBM Plex Mono')
    // Small capital labels are in the title font.
    expect(vars['font-key']).toBe(vars['font-title'])
  })

  it('uses the text font for small labels when the title font is a serif', () => {
    const vars = Object.fromEntries(fontVars('literata', 'golos'))
    expect(vars['font-key']).toBe(TEXT_FONTS.golos.family)
  })

  it('every font the learner can pick has Cyrillic, bundled with the app', () => {
    // Russian titles need no font of their own any more: each choice covers both languages.
    const files = (pkg: string): string =>
      readFileSync(join(ROOT, 'node_modules', pkg, 'package.json'), 'utf8') &&
      join(ROOT, 'node_modules', pkg, 'files')
    const has = (pkg: string, file: string): boolean => {
      try {
        readFileSync(join(files(pkg), file))
        return true
      } catch {
        return false
      }
    }
    expect(has('@fontsource-variable/unbounded', 'unbounded-cyrillic-wght-normal.woff2')).toBe(true)
    expect(has('@fontsource-variable/golos-text', 'golos-text-cyrillic-wght-normal.woff2')).toBe(
      true
    )
    expect(has('@fontsource-variable/literata', 'literata-cyrillic-opsz-normal.woff2')).toBe(true)
    expect(has('@fontsource/ibm-plex-sans', 'ibm-plex-sans-cyrillic-400-normal.woff2')).toBe(true)
    expect(Object.keys(TITLE_FONTS)).toEqual(['unbounded', 'literata', 'golos', 'system'])
    expect(Object.keys(TEXT_FONTS)).toEqual(['golos', 'plex', 'literata', 'system'])
  })
})

describe('the learner\'s choice ("Your look", batch 3)', () => {
  it('nothing stored is the look the app first opens with', () => {
    for (const raw of [null, undefined, '', 7, [], {}]) {
      expect(readLookChoice(raw)).toEqual(FIRST_OPEN_CHOICE)
    }
    expect(FIRST_OPEN_CHOICE).toEqual({
      gradient: 'plain',
      own: PRESETS.shore,
      titleFont: 'unbounded',
      textFont: 'golos',
      sand: 'normal',
      dot: 293
    })
  })

  it('keeps every valid field and drops only the ones that are not', () => {
    const good = {
      gradient: 'own',
      own: { h1: 300, h2: 20, k: 0.4 },
      titleFont: 'literata',
      textFont: 'plex',
      sand: 'more',
      dot: 150
    }
    expect(readLookChoice(good)).toEqual(good)
    // The dot's hue is a number from 0 to 360; anything else is the mark's own violet.
    for (const dot of [-1, 361, '150', null, NaN])
      expect(readLookChoice({ ...good, dot }).dot).toBe(FIRST_OPEN_CHOICE.dot)
    expect(
      readLookChoice({ ...good, gradient: 'neon', titleFont: 'comic', textFont: 3, sand: 'most' })
    ).toEqual({ ...FIRST_OPEN_CHOICE, own: good.own, dot: 150 })
    // A name every object has is not a preset or a font.
    expect(readLookChoice({ gradient: 'toString', titleFont: 'constructor' })).toEqual(
      FIRST_OPEN_CHOICE
    )
  })

  it('own colours must be two hues and a strength in range, or they are the first-open ones', () => {
    for (const own of [
      { h1: 361, h2: 20, k: 0.4 },
      { h1: -1, h2: 20, k: 0.4 },
      { h1: 10, h2: 20, k: 1.2 },
      { h1: 10, h2: 20 },
      { h1: '10', h2: 20, k: 0.4 },
      { h1: NaN, h2: 20, k: 0.4 },
      'red'
    ]) {
      expect(readLookChoice({ own }).own).toEqual(FIRST_OPEN_CHOICE.own)
    }
    expect(readLook({ h1: 10.4, h2: 359.6, k: 0.456 })).toEqual({ h1: 10, h2: 360, k: 0.46 })
  })

  it('names every hue in words, all the way round', () => {
    expect(
      [0, 19, 20, 44, 45, 80, 114, 115, 164, 165, 215, 274, 275, 324, 325, 360].map(hueName)
    ).toEqual([
      'pink',
      'pink',
      'red',
      'red',
      'orange',
      'yellow',
      'yellow',
      'green',
      'green',
      'teal',
      'blue',
      'blue',
      'purple',
      'purple',
      'pink',
      'pink'
    ])
    expect(hueName(-10)).toBe('pink')
    expect(hueName(440)).toBe('yellow')
    const used = new Set(Array.from({ length: 361 }, (_, h) => hueName(h)))
    expect([...used].sort()).toEqual([...HUE_NAMES].sort())
  })

  it('a preset means its own numbers, and "own" means his', () => {
    const own = { h1: 300, h2: 20, k: 0.4 }
    for (const id of PRESET_IDS) {
      expect(lookOf({ ...FIRST_OPEN_CHOICE, gradient: id, own })).toEqual(PRESETS[id])
    }
    expect(lookOf({ ...FIRST_OPEN_CHOICE, gradient: 'own', own })).toEqual(own)
  })

  it('puts the hues, the strength and every font variable on the page', () => {
    const vars = Object.fromEntries(
      choiceVars({ ...FIRST_OPEN_CHOICE, gradient: 'ink', titleFont: 'literata', textFont: 'plex' })
    )
    expect(vars['--look-h1']).toBe(String(PRESETS.ink.h1))
    expect(vars['--look-h2']).toBe(String(PRESETS.ink.h2))
    expect(vars['--look-k']).toBe(String(PRESETS.ink.k))
    expect(vars['--font']).toBe(TEXT_FONTS.plex.family)
    expect(vars['--font-title']).toBe(TITLE_FONTS.literata.family)
    // A serif title font leaves the small labels to the text font.
    expect(vars['--font-key']).toBe(TEXT_FONTS.plex.family)
    expect(Object.keys(vars).sort()).toEqual(
      [
        '--look-h1',
        '--look-h2',
        '--look-k',
        '--look-flat',
        '--look-dot',
        ...fontVars('unbounded', 'golos').map(([n]) => `--${n}`)
      ].sort()
    )
  })

  it('tells a lesson visual numbers and names only', () => {
    expect(
      kitLook({ ...FIRST_OPEN_CHOICE, gradient: 'moss', textFont: 'literata', sand: 'more' })
    ).toEqual({ ...PRESETS.moss, text: 'literata', sand: SAND_AMOUNTS.more })
    expect(SAND_AMOUNTS.less).toBeLessThan(SAND_AMOUNTS.normal)
    expect(SAND_AMOUNTS.normal).toBe(1)
    expect(SAND_AMOUNTS.more).toBeGreaterThan(SAND_AMOUNTS.normal)
  })

  it('every choice he can make keeps text readable: the choice only ever sets hues and a strength', () => {
    for (const id of PRESET_IDS) {
      for (const scheme of ['light', 'dark'] as const) {
        const c = resolveLook(PRESETS[id], scheme)
        for (const t of [0, 0.5, 1]) {
          expect(
            contrast(c.text, groundAt(PRESETS[id], scheme, t)),
            `${id} ${scheme}`
          ).toBeGreaterThanOrEqual(4.5)
        }
        expect(
          contrast(c.text, over(c.sheet, c.bg)),
          `${id} ${scheme} card`
        ).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})
