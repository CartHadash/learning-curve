import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A coloured stripe down one side of a row read as "made by a template" to him (2026-12-06);
// a selected row is a small card with a full, subtle border instead.
const FILES = ['src/renderer/src/styles/base.css', 'src/renderer/src/graph/graph.css']
const STRIPE = /inset\s+-?[2-9]px\s+0\s+0/

describe('no side stripes on rows', () => {
  for (const f of FILES)
    it(`${f} marks a chosen row without a side stripe`, () => {
      const css = readFileSync(join(__dirname, '../..', f), 'utf8')
      expect(css.split('\n').filter((l) => STRIPE.test(l))).toEqual([])
    })

  it('the selected lesson in the sidebar is set apart by its fill and a full border', () => {
    const css = readFileSync(join(__dirname, '../../src/renderer/src/styles/base.css'), 'utf8')
    const rule = css.slice(css.indexOf(".session-item[aria-current='true'] {"))
    const body = rule.slice(0, rule.indexOf('}'))
    expect(body).toContain('background: var(--panel)')
    expect(body).toContain('inset 0 0 0 1px var(--line-strong)')
  })
})
