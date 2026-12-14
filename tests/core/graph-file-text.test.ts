import { describe, expect, it } from 'vitest'
import { fileParts } from '../../src/core/graph/file-text'

const page = (n: number, chars: number): { page: number; text: string } => ({
  page: n,
  text: `Page ${n}. ${'word '.repeat(Math.max(0, Math.floor(chars / 5) - 2))}`
})

describe('fileParts', () => {
  it('keeps a short file in one part, with page markers', () => {
    const r = fileParts([page(1, 500), page(2, 500)])
    expect(r.parts).toHaveLength(1)
    expect(r.parts[0]).toContain('[Page 1]')
    expect(r.parts[0]).toContain('[Page 2]')
    expect(r.skipped).toBe(0)
    expect(r.truncated).toBe(false)
  })

  it('splits a long file into parts and stops after six', () => {
    const pages = Array.from({ length: 100 }, (_, i) => page(i + 1, 2000))
    const r = fileParts(pages)
    expect(r.parts).toHaveLength(6)
    expect(r.parts.every((p) => p.length <= 24_000)).toBe(true)
    expect(r.truncated).toBe(true)
  })

  it('skips and counts pages with no text', () => {
    const r = fileParts([page(1, 500), { page: 2, text: '  \n ' }, { page: 3, text: '' }])
    expect(r.skipped).toBe(2)
    expect(r.parts[0]).not.toContain('[Page 2]')
  })

  it('cuts a single huge page to fit a part', () => {
    const r = fileParts([page(1, 60_000)])
    expect(r.parts[0].length).toBeLessThanOrEqual(24_000)
  })
})
