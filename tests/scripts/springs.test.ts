import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @ts-expect-error: a plain .mjs build script, without type declarations
import { SPRINGS, spring, springTokens } from '../../scripts/motion/springs.mjs'

const points = (easing: string): number[] =>
  easing
    .slice('linear('.length, -1)
    .split(',')
    .map((p) => Number(p.trim().split(' ')[0]))

const tokens = readFileSync(join(__dirname, '../../src/renderer/src/styles/tokens.css'), 'utf8')

describe('spring curves (motion design 2026-12-03)', () => {
  it('writes a CSS linear() easing from 0 to 1', () => {
    const { easing } = spring({ stiffness: 600, damping: 34 })
    expect(easing.startsWith('linear(0,')).toBe(true)
    expect(easing.endsWith(', 1)')).toBe(true)
    expect(points(easing).length).toBeGreaterThanOrEqual(30)
  })

  it('an underdamped spring overshoots; a critically damped one never does', () => {
    expect(Math.max(...points(spring({ stiffness: 400, damping: 20 }).easing))).toBeGreaterThan(1)
    const critical = 2 * Math.sqrt(400)
    expect(
      Math.max(...points(spring({ stiffness: 400, damping: critical }).easing))
    ).toBeLessThanOrEqual(1)
    // Overdamped too: no overshoot and no crash.
    expect(Math.max(...points(spring({ stiffness: 400, damping: 80 }).easing))).toBeLessThanOrEqual(
      1
    )
  })

  it('every spring settles between 200 and 900 ms', () => {
    for (const [stiffness, damping] of Object.values(SPRINGS) as Array<[number, number]>) {
      const { ms } = spring({ stiffness, damping })
      expect(ms).toBeGreaterThanOrEqual(200)
      expect(ms).toBeLessThanOrEqual(900)
    }
  })

  it('tokens.css holds the block the script writes (run npm run springs after a change)', () => {
    const block = tokens.slice(
      tokens.indexOf('/* springs:start */'),
      tokens.indexOf('/* springs:end */') + '/* springs:end */'.length
    )
    expect(block).toBe(springTokens())
  })

  it('Reduce Motion stops every spring', () => {
    const reduced = tokens.slice(tokens.indexOf('@media (prefers-reduced-motion: reduce)'))
    for (const name of Object.keys(SPRINGS)) expect(reduced).toContain(`--dur-${name}: 0ms;`)
  })
})
