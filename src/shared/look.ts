/**
 * The look (new look design 2026-12-10): the learner picks two hues and a strength, and the app
 * fixes how light or dark every colour is, so text keeps its contrast whatever is picked. Every
 * colour here is OKLCH (lightness, chroma, hue), a colour space whose lightness matches the eye.
 *
 * This file is the one place the formulas live. `npm run look` writes them into tokens.css and
 * kit.css as CSS (`lookCss`, `kitCss`), and `resolveLook` works out the real screen colours for
 * any choice, which is what the contrast tests and the window's loading colour use.
 *
 * Plain TypeScript with no imports, so the script, both processes and the tests can all read it.
 */

/** The learner's three numbers: hue 1 and hue 2 in degrees, and a strength from 0 to 1. */
export interface Look {
  h1: number
  h2: number
  k: number
}

export type Scheme = 'light' | 'dark'

export const PRESETS = {
  paper: { h1: 85, h2: 70, k: 0.22 },
  ink: { h1: 285, h2: 235, k: 0.5 },
  dawn: { h1: 55, h2: 350, k: 0.8 },
  moss: { h1: 150, h2: 205, k: 0.65 },
  dusk: { h1: 290, h2: 25, k: 0.75 },
  /* Sand running into shallow water: the app's one material, as a place. */
  shore: { h1: 80, h2: 215, k: 0.6 }
} as const satisfies Record<string, Look>

/** The mark's own violet, as a hue. */
export const FIRST_OPEN_DOT = 293

/**
 * The plain look (his decision, 2026-12-13): no gradient. The ground is one quiet colour, barely
 * tinted, and the accents take the dot's hue, so the dot colour is the only colour he sets.
 */
export const plainLook = (dot: number): Look => ({ h1: dot, h2: dot, k: 0 })

/**
 * The look a new install opens with, and the one the stylesheets carry until Settings sets one:
 * plain, with the violet dot. (Shore, his pick on 2026-12-11, stays as one of the choices.)
 */
export const FIRST_OPEN: Look = plainLook(FIRST_OPEN_DOT)

/** How strong each end of the ground is, from the strength: chroma = base + perK × k. */
const CHROMA = {
  c1: { base: 0.012, perK: 0.06 },
  c2: { base: 0.016, perK: 0.085 }
} as const

type Chroma = number | { of: keyof typeof CHROMA; times: number }
type Hue = 'h1' | 'h2' | number

/** One colour: OKLCH, with the hue and (for the ground) the chroma left to the learner. */
interface Oklch {
  l: number
  c: Chroma
  h: Hue
  /** Opacity, 1 when left out. */
  a?: number
}
/** A colour halfway between the two ends of the ground, mixed in OKLCH. */
interface Mix {
  mix: ['g1', 'g2']
}
type Formula = Oklch | Mix

const c1 = (times = 1): Chroma => ({ of: 'c1', times })
const c2 = (times = 1): Chroma => ({ of: 'c2', times })

/**
 * Every colour, as [light, dark]. The lightness values are the app's; only hues and the ground's
 * chroma follow the learner. Colours that scripts read (text, accent) take no chroma from the
 * strength, so their CSS is a plain `oklch(…)` a canvas can use as it is.
 */
const COLOURS = {
  /* The ground: a gradient from --g1 (top left) to --g2 (bottom right). */
  g1: [
    { l: 0.962, c: c1(), h: 'h1' },
    { l: 0.225, c: c1(0.9), h: 'h1' }
  ],
  g2: [
    { l: 0.928, c: c2(), h: 'h2' },
    { l: 0.165, c: c2(), h: 'h2' }
  ],
  /* The ground as one flat colour, for the few places a gradient can't go. */
  bg: [{ mix: ['g1', 'g2'] }, { mix: ['g1', 'g2'] }],
  /* A shade darker than the ground. Solid, because the open sidebar slides over the page. */
  sidebar: [
    { l: 0.93, c: c1(0.95), h: 'h1' },
    { l: 0.185, c: c1(0.85), h: 'h1' }
  ],
  panel: [
    { l: 0.982, c: c1(0.35), h: 'h1' },
    { l: 0.26, c: c1(0.75), h: 'h1' }
  ],
  sheet: [
    { l: 0.982, c: c1(0.35), h: 'h1' },
    { l: 0.26, c: c1(0.75), h: 'h1' }
  ],
  'sheet-quiet': [
    { l: 0.972, c: c1(0.5), h: 'h1' },
    { l: 0.24, c: c1(0.8), h: 'h1' }
  ],
  field: [
    { l: 0.995, c: 0.004, h: 'h1' },
    { l: 0.285, c: c1(0.6), h: 'h1' }
  ],
  /* Opaque fill for diagram boxes (Mermaid can't shade translucent colours). */
  'diagram-fill': [
    { l: 0.982, c: c1(0.35), h: 'h1' },
    { l: 0.26, c: c1(0.75), h: 'h1' }
  ],
  line: [
    { l: 0.3, c: 0.05, h: 'h1', a: 0.16 },
    { l: 1, c: 0, h: 0, a: 0.13 }
  ],
  'line-strong': [
    { l: 0.3, c: 0.05, h: 'h1', a: 0.3 },
    { l: 1, c: 0, h: 0, a: 0.26 }
  ],
  text: [
    { l: 0.26, c: 0.06, h: 'h1' },
    { l: 0.95, c: 0.012, h: 'h1' }
  ],
  'text-2': [
    { l: 0.38, c: 0.05, h: 'h1' },
    { l: 0.85, c: 0.025, h: 'h1' }
  ],
  muted: [
    { l: 0.455, c: 0.04, h: 'h1' },
    { l: 0.74, c: 0.03, h: 'h1' }
  ],
  faint: [
    { l: 0.66, c: 0.03, h: 'h1' },
    { l: 0.5, c: 0.03, h: 'h1' }
  ],
  /* Actions, focus and what is selected: the first hue, deep in light and pale in dark. */
  accent: [
    { l: 0.38, c: 0.1, h: 'h1' },
    { l: 0.9, c: 0.05, h: 'h1' }
  ],
  'accent-ink': [
    { l: 0.97, c: 0.012, h: 'h1' },
    { l: 0.2, c: 0.04, h: 'h1' }
  ],
  'accent-soft': [
    { l: 0.38, c: 0.1, h: 'h1', a: 0.1 },
    { l: 0.9, c: 0.05, h: 'h1', a: 0.09 }
  ],
  'accent-line': [
    { l: 0.38, c: 0.1, h: 'h1', a: 0.55 },
    { l: 0.9, c: 0.05, h: 'h1', a: 0.4 }
  ],
  /* The main action (New lesson, Start): the text colour as a solid button. */
  ink: [
    { l: 0.26, c: 0.06, h: 'h1' },
    { l: 0.93, c: 0.015, h: 'h1' }
  ],
  'ink-text': [
    { l: 0.97, c: 0.012, h: 'h1' },
    { l: 0.2, c: 0.04, h: 'h1' }
  ],
  success: [
    { l: 0.435, c: 0.13, h: 150 },
    { l: 0.8, c: 0.16, h: 150 }
  ],
  'success-soft': [
    { l: 0.435, c: 0.13, h: 150, a: 0.1 },
    { l: 0.8, c: 0.16, h: 150, a: 0.13 }
  ],
  danger: [
    { l: 0.47, c: 0.19, h: 27 },
    { l: 0.76, c: 0.15, h: 27 }
  ],
  'danger-soft': [
    { l: 0.47, c: 0.19, h: 27, a: 0.08 },
    { l: 0.76, c: 0.15, h: 27, a: 0.12 }
  ],
  'warning-bg': [
    { l: 0.93, c: 0.06, h: 90 },
    { l: 0.6, c: 0.11, h: 80, a: 0.25 }
  ],
  'warning-text': [
    { l: 0.38, c: 0.08, h: 75 },
    { l: 0.86, c: 0.1, h: 88 }
  ],
  'warning-line': [
    { l: 0.75, c: 0.11, h: 85 },
    { l: 0.78, c: 0.11, h: 85, a: 0.45 }
  ],
  /* The veil over the page behind the tour's spotlight and an opened scan: the page dims, and
     keeps its colour. */
  veil: [
    { l: 0.25, c: 0.02, h: 'h1', a: 0.42 },
    { l: 0.08, c: 0.02, h: 'h1', a: 0.62 }
  ],
  /* A lighter veil behind a glass pop-up (search, the shortcut sheet), which shows what is
     behind it: a heavy veil would turn its glass grey. */
  'veil-soft': [
    { l: 0.25, c: 0.02, h: 'h1', a: 0.14 },
    { l: 0.08, c: 0.02, h: 'h1', a: 0.5 }
  ],
  /* Glass, for what floats above the page (menus, pop-ups, search, the open sidebar, the idea
     card): the card colour, see-through, over a blur of what is behind. Solid enough that text
     on it keeps its contrast even over a page full of writing (tests/shared/look.test.ts). */
  glass: [
    { l: 0.982, c: c1(0.35), h: 'h1', a: 0.66 },
    { l: 0.26, c: c1(0.75), h: 'h1', a: 0.68 }
  ],
  /* The open sidebar's glass: the sidebar's own shade. */
  'glass-side': [
    { l: 0.93, c: c1(0.95), h: 'h1', a: 0.74 },
    { l: 0.185, c: c1(0.85), h: 'h1', a: 0.7 }
  ],
  /* Glass catches the light: a pale rim all round, brightest along the top edge. */
  'glass-edge': [
    { l: 1, c: 0, h: 0, a: 0.75 },
    { l: 1, c: 0, h: 0, a: 0.18 }
  ],
  'glass-lit': [
    { l: 1, c: 0, h: 0, a: 0.95 },
    { l: 1, c: 0, h: 0, a: 0.24 }
  ]
} as const satisfies Record<string, readonly [Formula, Formula]>

export type ColourName = keyof typeof COLOURS
export const COLOUR_NAMES = Object.keys(COLOURS) as ColourName[]

/** The colours a lesson visual uses (src/visual-kit/kit.css), a subset of the app's. */
export const KIT_COLOURS: ColourName[] = [
  'g1',
  'g2',
  'bg',
  'panel',
  'field',
  'line',
  'line-strong',
  'text',
  'muted',
  'accent',
  'accent-ink',
  'accent-soft',
  'success',
  'success-soft',
  'danger',
  'danger-soft'
]

/** Shadows: not colours on their own, so written as they are. [light, dark]. */
const SHADOWS = {
  /* Flat pages: borders separate things. Only what floats above the page casts a shadow. */
  'shadow-sheet': ['none', 'none'],
  'shadow-float': [
    '0 10px 30px oklch(0.3 0.05 var(--look-h1) / 0.16), 0 1px 3px oklch(0.3 0.05 var(--look-h1) / 0.1)',
    '0 12px 36px oklch(0 0 0 / 0.55), 0 1px 3px oklch(0 0 0 / 0.4)'
  ],
  /* Glass: the floating shadow, and the light along its top edge. */
  'shadow-glass': [
    'inset 0 1px 0 var(--glass-lit), var(--shadow-float)',
    'inset 0 1px 0 var(--glass-lit), var(--shadow-float)'
  ]
} as const

/* ---------- Fonts ---------- */

/**
 * A title font and what goes with it: Unbounded is far wider than a book serif, so each font
 * carries its own weight, letter spacing and size (as a share of the size the stylesheet names).
 */
export interface TitleFont {
  name: string
  family: string
  weight: number
  tracking: string
  scale: number
  /** A serif's small capitals look weak, so labels use the text font instead. */
  serif: boolean
}

export const TITLE_FONTS = {
  unbounded: {
    name: 'Unbounded',
    family: "'Unbounded Variable', -apple-system, system-ui, sans-serif",
    weight: 600,
    tracking: '-0.02em',
    scale: 0.87,
    serif: false
  },
  literata: {
    name: 'Literata',
    family: "'Literata Variable', 'Iowan Old Style', Georgia, serif",
    weight: 650,
    tracking: '-0.01em',
    scale: 1,
    serif: true
  },
  golos: {
    name: 'Golos Text',
    family: "'Golos Text Variable', -apple-system, system-ui, sans-serif",
    weight: 750,
    tracking: '-0.02em',
    scale: 0.94,
    serif: false
  },
  system: {
    name: "Mac's font",
    family: '-apple-system, system-ui, sans-serif',
    weight: 700,
    tracking: '-0.02em',
    scale: 0.94,
    serif: false
  }
} as const satisfies Record<string, TitleFont>

export const TEXT_FONTS = {
  golos: {
    name: 'Golos Text',
    family: "'Golos Text Variable', -apple-system, system-ui, sans-serif"
  },
  plex: { name: 'IBM Plex Sans', family: "'IBM Plex Sans', -apple-system, system-ui, sans-serif" },
  literata: { name: 'Literata', family: "'Literata Variable', 'Iowan Old Style', Georgia, serif" },
  system: { name: "Mac's font", family: '-apple-system, system-ui, sans-serif' }
} as const

export type TitleFontId = keyof typeof TITLE_FONTS
export type TextFontId = keyof typeof TEXT_FONTS

export const FIRST_OPEN_FONTS: { title: TitleFontId; text: TextFontId } = {
  title: 'unbounded',
  text: 'golos'
}

export const MONO_FONT = "'IBM Plex Mono', ui-monospace, 'SF Mono', Menlo, monospace"

/** The font properties for a choice of fonts, as [name, value] pairs without the leading `--`. */
export function fontVars(title: TitleFontId, text: TextFontId): [string, string][] {
  const t: TitleFont = TITLE_FONTS[title]
  return [
    ['font', TEXT_FONTS[text].family],
    ['font-mono', MONO_FONT],
    ['font-title', t.family],
    ['font-title-weight', String(t.weight)],
    ['font-title-tracking', t.tracking],
    ['font-title-scale', String(t.scale)],
    /* Small capital labels: the title font, or the text font when the title font is a serif. */
    ['font-key', t.serif ? TEXT_FONTS[text].family : t.family]
  ]
}

/* ---------- The learner's choice ("Your look" in Settings, Appearance) ---------- */

export type PresetId = keyof typeof PRESETS
/** The ground: plain (one colour), one of the gradients, or the learner's own two colours. */
export type GradientId = 'plain' | PresetId | 'own'
export const PRESET_IDS = Object.keys(PRESETS) as PresetId[]

/** How many grains the sand has, as a share of the normal amount. */
export const SAND_AMOUNTS = { less: 0.55, normal: 1, more: 1.7 } as const
export type SandId = keyof typeof SAND_AMOUNTS

export interface LookChoice {
  /** 'plain', a preset's name, or 'own' for the learner's own colours below. */
  gradient: GradientId
  /** The learner's own colours; kept while a preset is chosen, so going back finds them. */
  own: Look
  titleFont: TitleFontId
  textFont: TextFontId
  sand: SandId
  /**
   * The hue of the dot (0 to 360): the dot in the mark, the dot in every icon, the dictation dot
   * and the rings and small lights that match it. Violet until the learner picks another.
   */
  dot: number
}

/** What the app opens with, and what an update starts everyone at. */
export const FIRST_OPEN_CHOICE: LookChoice = {
  gradient: 'plain',
  /* His own colours start from Shore, so "Your own" is a gradient to adjust and not a grey. */
  own: PRESETS.shore,
  titleFont: FIRST_OPEN_FONTS.title,
  textFont: FIRST_OPEN_FONTS.text,
  sand: 'normal',
  dot: FIRST_OPEN_DOT
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

/** Two hues (0 to 360) and a strength (0 to 1), or null when any of them is not one. */
export function readLook(raw: unknown): Look | null {
  if (!isRecord(raw)) return null
  const { h1, h2, k } = raw
  if (!within(h1, 0, 360) || !within(h2, 0, 360) || !within(k, 0, 1)) return null
  return { h1: Math.round(h1), h2: Math.round(h2), k: Math.round(k * 100) / 100 }
}

/**
 * A valid choice out of anything: what was stored, what a window sent, or nothing. Each field is
 * judged on its own, and one that is missing or not from the lists falls back to the first-open
 * look, so a damaged value can never leave the app unreadable or stop it opening.
 */
export function readLookChoice(raw: unknown): LookChoice {
  const o = isRecord(raw) ? raw : {}
  const first = FIRST_OPEN_CHOICE
  const has = (table: object, v: unknown): boolean =>
    typeof v === 'string' && Object.hasOwn(table, v)
  return {
    gradient:
      o.gradient === 'plain' || o.gradient === 'own' || has(PRESETS, o.gradient)
        ? (o.gradient as GradientId)
        : first.gradient,
    own: readLook(o.own) ?? first.own,
    titleFont: has(TITLE_FONTS, o.titleFont) ? (o.titleFont as TitleFontId) : first.titleFont,
    textFont: has(TEXT_FONTS, o.textFont) ? (o.textFont as TextFontId) : first.textFont,
    sand: has(SAND_AMOUNTS, o.sand) ? (o.sand as SandId) : first.sand,
    dot: within(o.dot, 0, 360) ? Math.round(o.dot) : first.dot
  }
}

/** The two hues and the strength a choice means. */
/**
 * What to call a hue in words, so a colour slider can say "Yellow" and not "80°". The bands are
 * where OKLCH's hue circle changes name at the lightness the app's backgrounds use.
 */
export const HUE_NAMES = [
  'pink',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple'
] as const
export type HueName = (typeof HUE_NAMES)[number]
/** Each name's first degree; pink also runs from the last band round to the first. */
const HUE_STARTS: [number, HueName][] = [
  [20, 'red'],
  [45, 'orange'],
  [75, 'yellow'],
  [115, 'green'],
  [165, 'teal'],
  [210, 'blue'],
  [275, 'purple'],
  [325, 'pink']
]
export function hueName(h: number): HueName {
  const d = ((h % 360) + 360) % 360
  let name: HueName = 'pink'
  for (const [from, n] of HUE_STARTS) if (d >= from) name = n
  return name
}

export function lookOf(choice: LookChoice): Look {
  if (choice.gradient === 'plain') return plainLook(choice.dot)
  return choice.gradient === 'own' ? choice.own : PRESETS[choice.gradient]
}

/** Every property a choice sets on the page, as [name, value] pairs with the leading `--`. */
export function choiceVars(choice: LookChoice): [string, string][] {
  const look = lookOf(choice)
  return [
    ['--look-h1', String(look.h1)],
    ['--look-h2', String(look.h2)],
    ['--look-k', String(look.k)],
    /* 1 makes the ground one flat colour; 0 lets it run from the first colour to the second. */
    ['--look-flat', choice.gradient === 'plain' ? '1' : '0'],
    ['--look-dot', String(choice.dot)],
    ...fontVars(choice.titleFont, choice.textFont).map(([n, v]): [string, string] => [`--${n}`, v])
  ]
}

/**
 * What a lesson visual is told: numbers, and the text font by its name in the kit's own list. A
 * visual sits in a locked frame, so it takes nothing it could not check.
 */
export interface KitLook {
  h1: number
  h2: number
  k: number
  text: TextFontId
  sand: number
}

export function kitLook(choice: LookChoice): KitLook {
  return { ...lookOf(choice), text: choice.textFont, sand: SAND_AMOUNTS[choice.sand] }
}

/* ---------- Writing the CSS ---------- */

const num = (n: number): string => String(Number(n.toFixed(4)))

function chromaCss(c: Chroma): string {
  if (typeof c === 'number') return num(c)
  return c.times === 1 ? `var(--look-${c.of})` : `calc(var(--look-${c.of}) * ${num(c.times)})`
}

function colourCss(f: Formula): string {
  if ('mix' in f) return `color-mix(in oklch, var(--${f.mix[0]}), var(--${f.mix[1]}))`
  const hue = typeof f.h === 'number' ? num(f.h) : `var(--look-${f.h})`
  const alpha = f.a === undefined ? '' : ` / ${num(f.a)}`
  return `oklch(${num(f.l)} ${chromaCss(f.c)} ${hue}${alpha})`
}

const NOTE = '/* Written by `npm run look` (src/shared/look.ts). Do not edit by hand. */'

/** The learner's numbers and what follows from them, the same in light and dark. */
function inputLines(look: Look): string[] {
  return [
    `--look-h1: ${num(look.h1)};`,
    `--look-h2: ${num(look.h2)};`,
    `--look-k: ${num(look.k)};`,
    ...(Object.keys(CHROMA) as (keyof typeof CHROMA)[]).map(
      (name) =>
        `--look-${name}: calc(${num(CHROMA[name].base)} + ${num(CHROMA[name].perK)} * var(--look-k));`
    )
  ]
}

function colourLines(names: ColourName[], scheme: Scheme): string[] {
  const i = scheme === 'light' ? 0 : 1
  return names.map((name) => `--${name}: ${colourCss(COLOURS[name][i])};`)
}

function shadowLines(scheme: Scheme): string[] {
  const i = scheme === 'light' ? 0 : 1
  return (Object.keys(SHADOWS) as (keyof typeof SHADOWS)[]).map(
    (name) => `--${name}: ${SHADOWS[name][i]};`
  )
}

/** Lines too long for the formatter's taste are marked, so `npm run format` leaves them whole. */
const block = (lines: string[], indent: string): string =>
  [NOTE, ...lines]
    .flatMap((line) =>
      indent.length + line.length > 100 && line !== NOTE ? ['/* prettier-ignore */', line] : [line]
    )
    .map((line) => indent + line)
    .join('\n')

/** The two blocks for tokens.css: fonts, the learner's numbers and every colour. */
export function lookCss(): { light: string; dark: string } {
  const fonts = fontVars(FIRST_OPEN_FONTS.title, FIRST_OPEN_FONTS.text).map(
    ([name, value]) => `--${name}: ${value};`
  )
  return {
    light: block(
      [
        ...fonts,
        ...inputLines(FIRST_OPEN),
        ...colourLines(COLOUR_NAMES, 'light'),
        ...shadowLines('light')
      ],
      '  '
    ),
    dark: block([...colourLines(COLOUR_NAMES, 'dark'), ...shadowLines('dark')], '    ')
  }
}

/** The two blocks for kit.css: the learner's numbers and the colours a visual uses. */
export function kitCss(): { light: string; dark: string } {
  return {
    light: block([...inputLines(FIRST_OPEN), ...colourLines(KIT_COLOURS, 'light')], '  '),
    dark: block(colourLines(KIT_COLOURS, 'dark'), '    ')
  }
}

/** Puts `text` between the `name:start` and `name:end` comment markers of a stylesheet. */
export function writeBetween(css: string, name: string, text: string): string {
  const startMark = `/* ${name}:start */`
  const endMark = `/* ${name}:end */`
  const start = css.indexOf(startMark)
  const end = css.indexOf(endMark)
  if (start < 0 || end < start) throw new Error(`the stylesheet has no ${name} markers`)
  const indent = css.slice(css.lastIndexOf('\n', end) + 1, end)
  return `${css.slice(0, start + startMark.length)}\n${text}\n${indent}${css.slice(end)}`
}

/* ---------- Working out the real colours ---------- */

/** A screen colour: red, green and blue from 0 to 1 (sRGB), and opacity. */
export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

interface Lch {
  l: number
  c: number
  h: number
  a: number
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))

/** OKLCH to sRGB (Björn Ottosson's OKLab matrices). Colours a screen can't show are clipped. */
export function oklchToRgb(l: number, c: number, h: number, a = 1): Rgba {
  const rad = (h * Math.PI) / 180
  const A = c * Math.cos(rad)
  const B = c * Math.sin(rad)
  const L = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const M = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const S = (l - 0.0894841775 * A - 1.291485548 * B) ** 3
  const gamma = (x: number): number =>
    clamp01(x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(x, 0) ** (1 / 2.4) - 0.055)
  return {
    r: gamma(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    g: gamma(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    b: gamma(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
    a
  }
}

/** A point between two OKLCH colours, hue going the shorter way round (as CSS does). */
function between(x: Lch, y: Lch, t: number): Lch {
  let dh = (((y.h - x.h) % 360) + 540) % 360
  dh -= 180
  return {
    l: x.l + (y.l - x.l) * t,
    c: x.c + (y.c - x.c) * t,
    h: x.h + dh * t,
    a: x.a + (y.a - x.a) * t
  }
}

function lch(name: ColourName, look: Look, scheme: Scheme): Lch {
  const f: Formula = COLOURS[name][scheme === 'light' ? 0 : 1]
  if ('mix' in f) return between(lch(f.mix[0], look, scheme), lch(f.mix[1], look, scheme), 0.5)
  const c =
    typeof f.c === 'number' ? f.c : (CHROMA[f.c.of].base + CHROMA[f.c.of].perK * look.k) * f.c.times
  const h = typeof f.h === 'number' ? f.h : look[f.h]
  return { l: f.l, c, h, a: f.a ?? 1 }
}

const toRgb = (x: Lch): Rgba => oklchToRgb(x.l, x.c, x.h, x.a)

/** Every colour for one choice of look, as the screen shows it. */
export function resolveLook(look: Look, scheme: Scheme): Record<ColourName, Rgba> {
  return Object.fromEntries(
    COLOUR_NAMES.map((name) => [name, toRgb(lch(name, look, scheme))])
  ) as Record<ColourName, Rgba>
}

/** The ground's gradient at `t` from 0 (top left) to 1 (bottom right). */
export function groundAt(look: Look, scheme: Scheme, t: number): Rgba {
  return toRgb(between(lch('g1', look, scheme), lch('g2', look, scheme), t))
}

/** A see-through colour laid over an opaque one. */
export function over(top: Rgba, under: Rgba): Rgba {
  const mix = (x: number, y: number): number => x * top.a + y * (1 - top.a)
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 }
}

/** `#rrggbb` for an opaque colour. */
export function hex(colour: Rgba): string {
  const part = (x: number): string =>
    Math.round(clamp01(x) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${part(colour.r)}${part(colour.g)}${part(colour.b)}`
}

/** `#rrggbb`, or `rgba(…)` when the colour is see-through: forms every colour reader knows. */
export function cssRgb(colour: Rgba): string {
  if (colour.a >= 1) return hex(colour)
  const part = (x: number): number => Math.round(clamp01(x) * 255)
  return `rgba(${part(colour.r)}, ${part(colour.g)}, ${part(colour.b)}, ${num(colour.a)})`
}

/** WCAG relative luminance of an opaque colour. */
export function luminance(colour: Rgba): number {
  const linear = (x: number): number => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(colour.r) + 0.7152 * linear(colour.g) + 0.0722 * linear(colour.b)
}

/** WCAG contrast between two opaque colours, from 1 to 21. AA text needs 4.5. */
export function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
