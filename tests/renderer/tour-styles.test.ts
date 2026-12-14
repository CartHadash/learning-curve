import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string =>
  readFileSync(join(__dirname, '../../src/renderer/src', path), 'utf8')
const tour = read('tour/tour.css')
const base = read('styles/base.css')
/** The text of a rule from its selector line to its closing brace at column 0. */
const block = (css: string, start: string): string => {
  const i = css.indexOf(start)
  expect(i, start).toBeGreaterThan(-1)
  return css.slice(i, css.indexOf('\n}', i))
}

describe('the tour overlay leaves the app’s layout alone', () => {
  it('its host is no grid item: the app grid has no row template, so an extra item would take half the height from the main column', () => {
    // The premise: the app is a grid sized by its columns only.
    const app = block(base, '.app {')
    expect(app).toMatch(/display:\s*grid/)
    expect(app).not.toMatch(/grid-template-rows/)
    // The host draws no box of its own; the overlay inside it is fixed to the window.
    expect(block(tour, '.tour-host {')).toMatch(/display:\s*contents/)
    expect(block(tour, '.tour {')).toMatch(/position:\s*fixed/)
  })
})
