import { describe, expect, it } from 'vitest'
import { NEW_SUBJECT_COLOURS, nextColour } from '../../src/core/subjects/colours'
import { CATALOG } from '../../src/core/subjects/catalog'

describe('nextColour', () => {
  it('skips the colours already taken', () => {
    expect(nextColour([])).toBe('#F472B6')
    expect(nextColour(['#f472b6', '#22D3EE'])).toBe('#A3E635')
  })

  it('never repeats past the palette', () => {
    const taken: string[] = []
    for (let i = 0; i < 20; i++) taken.push(nextColour(taken))
    expect(new Set(taken.map((c) => c.toLowerCase())).size).toBe(20)
    const catalogue = CATALOG.map((s) => s.colour.toLowerCase())
    for (const c of taken) expect(catalogue).not.toContain(c.toLowerCase())
    expect(NEW_SUBJECT_COLOURS).toHaveLength(8)
    expect(taken[10]).toMatch(/^#[0-9A-Fa-f]{6}$/)
  })
})
