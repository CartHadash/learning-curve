/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript build script */
/**
 * Draws the app icon (new look design 2026-12-10, "Logo": C1, Glass): a lowercase l drawn with an
 * even line and made of glass, with a glass bead for its dot, on a blue-violet ground.
 *
 * The letter is one line with round ends: a stem that turns into a foot. Glass is three things
 * laid over it: light along its upper left edge, a shade along its lower right, and a soft shadow
 * under it. The dot is the bead the graph shows for an idea known well.
 *
 * `node scripts/icon/draw.mjs` writes the SVG originals and the sidebar's mark shape; then
 * `scripts/icon/render.mjs` turns the SVGs into the icon files (`npm run icon` runs both).
 */
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The icon's ground, top left to bottom right: oklch(0.52 0.15 282) to oklch(0.3 0.12 256). */
export const GROUND = ['#5e59bb', '#002a68']
const VIOLET = '#a78bfa'
/** The glass letter, lit end to shaded end. */
const GLASS = ['#ffffff', '#bfb1ff']

/** The letter's centreline in 1024 canvas units: down the stem, round the bend, along the foot. */
const STEM_X = 388
const TOP = 292
const BEND = 598
const FOOT_Y = 728
const FOOT_END = 518
/** The line from `top`, with the foot ending `short` of its full length (for the inner lines). */
const letter = (top = TOP, short = 0) =>
  `M${STEM_X} ${top} V${BEND} Q${STEM_X} ${FOOT_Y} ${FOOT_END - short} ${FOOT_Y}`
const DOT = { cx: 676, cy: 714 }

const FULL = { width: 94, dot: 58, edge: 24, lit: 12, shade: 14 }
/** For 16 and 32 px, and the sidebar's mark: a heavier line and a bigger dot, which survive. */
const HEAVY = { width: 126, dot: 78, edge: 30, lit: 18, shade: 20 }

/** The glass bead: a lit sphere with a glint, a pale rim and a shadow on the ground. */
function bead({ cx, cy }, r, ids) {
  const [gx, gy] = [cx - r * 0.3, cy - r * 0.38]
  return `<ellipse cx="${cx + 4}" cy="${(cy + r * 0.92).toFixed(1)}" rx="${(r * 0.8).toFixed(1)}" ry="${(r * 0.2).toFixed(1)}" fill="#0b0a2a" opacity="0.3"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${ids}bead)"/>
  <ellipse cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" rx="${(r * 0.3).toFixed(1)}" ry="${(r * 0.19).toFixed(1)}" fill="#fff" opacity="0.9" transform="rotate(-32 ${gx.toFixed(1)} ${gy.toFixed(1)})"/>
  <circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="none" stroke="#fff" stroke-opacity="0.4" stroke-width="5"/>`
}

/**
 * The glass l and its bead, without the icon's body: also what the opening screen shows. `ids`
 * goes in front of the names of the gradients and the shadow, so a page can hold it safely.
 */
export function glassGlyph({ heavy, ids = '' }) {
  const g = heavy ? HEAVY : FULL
  return `<g filter="url(#${ids}lift)">
    <path d="${letter()}" fill="none" stroke="url(#${ids}glass)" stroke-width="${g.width}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${letter(TOP + 14, 8)}" fill="none" stroke="#7d68e6" stroke-opacity="0.45" stroke-width="${g.shade}" stroke-linecap="round" transform="translate(${g.edge} ${g.edge})"/>
    <path d="${letter(TOP + 20, 18)}" fill="none" stroke="#fff" stroke-width="${g.lit}" stroke-linecap="round" transform="translate(${-g.edge} ${-g.edge})"/>
  </g>
  ${bead(DOT, g.dot, ids)}`
}

/** The gradients and the shadow that `glassGlyph` draws with. */
export const glassDefs = (
  ids = ''
) => `<linearGradient id="${ids}glass" x1="0" y1="0" x2="0.5" y2="1"><stop offset="0" stop-color="${GLASS[0]}"/><stop offset="1" stop-color="${GLASS[1]}"/></linearGradient>
  <radialGradient id="${ids}bead" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#ece4ff"/><stop offset="0.45" stop-color="${VIOLET}"/><stop offset="1" stop-color="#6f4ddb"/></radialGradient>
  <filter id="${ids}lift" x="-30%" y="-20%" width="170%" height="150%"><feDropShadow dx="8" dy="18" stdDeviation="16" flood-color="#0b0a2a" flood-opacity="0.45"/></filter>`

/**
 * The app icon as SVG: the macOS icon body (824 px, corner 186, on 1024) with the glass l. The
 * ground's gradient ends at the far corner, so no edge shows where it stops.
 */
export function iconSvg({ heavy }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<defs>
  <linearGradient id="ground" x1="0" y1="0" x2="0.42" y2="1.2"><stop offset="0" stop-color="${GROUND[0]}"/><stop offset="1" stop-color="${GROUND[1]}"/></linearGradient>
  <radialGradient id="sheen" cx="30%" cy="18%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity="0.26"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.5"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <filter id="sh" x="-10%" y="-10%" width="120%" height="130%">
    <feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity="0.28"/>
  </filter>
  ${glassDefs()}
</defs>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#ground)" filter="url(#sh)"/>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#sheen)"/>
<rect x="104" y="104" width="816" height="816" rx="182" fill="none" stroke="url(#rim)" stroke-width="8"/>
${glassGlyph({ heavy })}
</svg>
`
}

/**
 * The mark for the sidebar: the heavy letter as a flat line (it shows at about 22 px) and its
 * dot, without the body, in a square viewBox around the two.
 */
export function markShape() {
  const half = HEAVY.width / 2
  const [x0, x1] = [STEM_X - half, DOT.cx + HEAVY.dot]
  const [y0, y1] = [TOP - half, FOOT_Y + half]
  const side = Math.ceil(Math.max(x1 - x0, y1 - y0) + 24)
  const left = Math.floor((x0 + x1) / 2 - side / 2)
  const top = Math.floor((y0 + y1) / 2 - side / 2)
  return {
    viewBox: `${left} ${top} ${side} ${side}`,
    path: letter(),
    width: HEAVY.width,
    dot: { ...DOT, r: HEAVY.dot }
  }
}

/** The text of `src/renderer/src/components/appMarkShape.ts`. */
export function markModule() {
  const m = markShape()
  return `// Generated by scripts/icon/draw.mjs (npm run icon). Do not edit by hand.
/** The app mark for the sidebar: the l as one even line, and its dot. */
export const APP_MARK = {
  viewBox: '${m.viewBox}',
  path: '${m.path}',
  width: ${m.width},
  dot: { cx: ${m.dot.cx}, cy: ${m.dot.cy}, r: ${m.dot.r} }
} as const
`
}

/**
 * The opening screen's logo (src/renderer/index.html holds a copy between its `opening-logo`
 * markers; a test fails when the two differ): the glass l for the icon's ground, and under it
 * the flat mark it turns into on its way to the sidebar. Both share the mark's viewBox, so the
 * letter lands exactly on the sidebar's own.
 */
export function openingLogo() {
  const m = markShape()
  return `<!-- prettier-ignore -->
      <svg class="opening-logo" viewBox="${m.viewBox}" aria-hidden="true">
        <defs>
          ${glassDefs('opening-').split('\n').join('\n        ')}
        </defs>
        <g class="opening-flat">
          <path d="${m.path}" fill="none" stroke="currentColor" stroke-width="${m.width}" stroke-linecap="round" stroke-linejoin="round" />
          <circle cx="${m.dot.cx}" cy="${m.dot.cy}" r="${m.dot.r}" fill="${VIOLET}" />
        </g>
        <g class="opening-glass">
          ${glassGlyph({ heavy: true, ids: 'opening-' }).split('\n').join('\n        ')}
        </g>
      </svg>`
}

/** `html` with the opening screen's logo written between its `opening-logo` markers. */
export function withOpeningLogo(html) {
  const [startMark, endMark] = ['<!-- opening-logo:start -->', '<!-- opening-logo:end -->']
  const [start, end] = [html.indexOf(startMark), html.indexOf(endMark)]
  if (start < 0 || end < start) throw new Error('index.html has no opening-logo markers')
  const indent = html.slice(html.lastIndexOf('\n', end) + 1, end)
  return `${html.slice(0, start + startMark.length)}\n${indent}${openingLogo()}\n${indent}${html.slice(end)}`
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
  mkdirSync(join(root, 'build/icon'), { recursive: true })
  const page = join(root, 'src/renderer/index.html')
  writeFileSync(page, withOpeningLogo(readFileSync(page, 'utf8')))
  console.log('wrote the opening logo into src/renderer/index.html')
  const files = {
    'build/icon/icon.svg': iconSvg({ heavy: false }),
    'build/icon/icon-small.svg': iconSvg({ heavy: true }),
    'src/renderer/src/components/appMarkShape.ts': markModule()
  }
  for (const [path, text] of Object.entries(files)) {
    writeFileSync(join(root, path), text)
    console.log(`wrote ${path}`)
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
)
  main()
