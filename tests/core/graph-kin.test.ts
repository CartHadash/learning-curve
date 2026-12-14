import { describe, expect, it } from 'vitest'
import { kinLinks } from '../../src/core/graph/kin'

const idea = (
  id: number,
  tag: string | null,
  sources: string[] = []
): { id: number; tag: string | null; sources: string[] } => ({ id, tag, sources })
const pairs = (l: Array<{ source: number; target: number }>): string[] =>
  l.map((p) => `${p.source}-${p.target}`).sort()

describe('kinLinks: similar ideas, so the graph can draw them closer (2026-12-06)', () => {
  it('joins ideas that share a tag, each to its next two in id order', () => {
    expect(
      pairs(kinLinks([idea(3, 'numpy'), idea(1, 'numpy'), idea(2, 'numpy'), idea(4, 'numpy')]))
    ).toEqual(['1-2', '1-3', '2-3', '2-4', '3-4'])
  })

  it('joins ideas from the same lesson too, once per pair', () => {
    const l = kinLinks([
      idea(1, 'numpy', ['session:a']),
      idea(2, 'numpy', ['session:a']),
      idea(5, null, ['session:a'])
    ])
    expect(pairs(l)).toEqual(['1-2', '1-5', '2-5'])
  })

  it('ignores a missing or blank tag, and stays small for a big group', () => {
    expect(kinLinks([idea(1, null), idea(2, ''), idea(3, '  ')])).toEqual([])
    const many = Array.from({ length: 200 }, (_, i) => idea(i + 1, 'pandas'))
    expect(kinLinks(many).length).toBeLessThanOrEqual(2 * 200)
  })

  it('matches tags whatever their case', () => {
    expect(pairs(kinLinks([idea(1, 'NumPy'), idea(2, 'numpy')]))).toEqual(['1-2'])
  })
})
