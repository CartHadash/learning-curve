/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript build script */
/**
 * Spring curves for CSS (motion design 2026-12-03). Each spring (stiffness, damping, mass 1) is
 * solved as a damped oscillator from 0 to 1 and sampled into a CSS `linear()` easing, with the
 * time it takes to settle within 0.1% of its end. `npm run springs` writes them into tokens.css
 * between the springs markers; a test fails when the two differ.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Name → [stiffness, damping]. Starting values from the design, tuned by eye. */
export const SPRINGS = {
  /** A press: quick and firm. */
  press: [600, 34],
  /** Letting go: a little loose, so it springs back. */
  release: [400, 20],
  /** Popovers and menus opening. */
  pop: [420, 26],
  /** Panels and pages arriving. */
  settle: [380, 32]
}

const POINTS = 40

/** Where a spring released at 0 towards 1 is after `t` seconds. */
function position(t, stiffness, damping, mass) {
  const w0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta)
    return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t))
  }
  if (zeta === 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t)
  const s = Math.sqrt(zeta * zeta - 1)
  const r1 = -w0 * (zeta - s)
  const r2 = -w0 * (zeta + s)
  return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1)
}

/** The spring as a CSS easing, and how long (ms, a multiple of 10) it takes to settle. */
export function spring({ stiffness, damping, mass = 1 }) {
  let last = 0
  for (let ms = 0; ms <= 5000; ms++)
    if (Math.abs(1 - position(ms / 1000, stiffness, damping, mass)) >= 0.001) last = ms
  const ms = Math.ceil((last + 1) / 10) * 10
  const pts = [0]
  for (let i = 1; i < POINTS; i++) {
    const x = position(((ms / 1000) * i) / POINTS, stiffness, damping, mass)
    pts.push(Math.round(x * 1000) / 1000)
  }
  pts.push(1)
  return { easing: `linear(${pts.join(', ')})`, ms }
}

/** The CSS block that goes between the markers in tokens.css. */
export function springTokens() {
  const lines = ['/* springs:start */']
  lines.push(
    '  /* Written by `npm run springs` (scripts/motion/springs.mjs). Do not edit by hand. */'
  )
  for (const [name, [stiffness, damping]] of Object.entries(SPRINGS)) {
    const { easing, ms } = spring({ stiffness, damping })
    // One line per curve: Prettier would put each of its 41 points on a line of its own.
    lines.push(
      '  /* prettier-ignore */',
      `  --spring-${name}: ${easing};`,
      `  --dur-${name}: ${ms}ms;`
    )
  }
  lines.push('  /* springs:end */')
  return lines.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../src/renderer/src/styles/tokens.css'
  )
  const css = readFileSync(file, 'utf8')
  const start = css.indexOf('/* springs:start */')
  const end = css.indexOf('/* springs:end */') + '/* springs:end */'.length
  if (start < 0 || end < start) throw new Error('tokens.css has no springs markers')
  writeFileSync(file, css.slice(0, start) + springTokens() + css.slice(end))
  console.log('wrote the spring tokens into tokens.css')
}
