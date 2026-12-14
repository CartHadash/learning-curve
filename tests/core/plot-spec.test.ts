import { describe, expect, it } from 'vitest'
import { parsePlotSpec } from '../../src/core/plot/spec'

const ok = (text: string): ReturnType<typeof parsePlotSpec> & { ok: true } => {
  const r = parsePlotSpec(text)
  if (!r.ok) throw new Error(`expected ok, got: ${r.reason}`)
  return r
}
const bad = (o: unknown): string => {
  const r = parsePlotSpec(typeof o === 'string' ? o : JSON.stringify(o))
  if (r.ok) throw new Error('expected a refusal')
  return r.reason
}

describe('parsePlotSpec', () => {
  it("reads the design's example", () => {
    const { spec } = ok(
      '{"fn": ["a x^2 + b x + c"], "params": {"a": {"min": -3, "max": 3, "value": 1, "step": 0.1}}, "x": [-5, 5], "y": [-4, 6]}'
    )
    expect(spec.fn).toEqual(['a x^2 + b x + c'])
    expect(spec.params.a).toEqual({ min: -3, max: 3, value: 1, step: 0.1 })
    expect(spec.x).toEqual([-5, 5])
    expect(spec.y).toEqual([-4, 6])
    expect(spec.points).toEqual([])
  })

  it('fills in what is left out and keeps a slider inside its range', () => {
    const { spec } = ok(
      JSON.stringify({ fn: ['x^2'], params: { k: { min: 0, max: 2, value: 5 } } })
    )
    expect(spec.x).toEqual([-10, 10])
    expect(spec.y).toBeNull()
    expect(spec.params.k).toEqual({ min: 0, max: 2, value: 2, step: 0.02 })
  })

  it('reads key points, with or without labels', () => {
    const { spec } = ok(
      JSON.stringify({
        fn: ['x^2'],
        points: [
          [0, 0, 'vertex'],
          [1, 1]
        ]
      })
    )
    expect(spec.points).toEqual([
      { x: 0, y: 0, label: 'vertex' },
      { x: 1, y: 1 }
    ])
  })

  it('accepts LaTeX written with single backslashes, as people (and Claude) often do', () => {
    // Raw text as typed: one backslash each. JSON would read \f as a form feed and \s as an error.
    const { spec } = ok(String.raw`{"fn": ["\frac{1}{x}", "\sin(2x)", "\\sqrt{x}"]}`)
    expect(spec.fn).toEqual(['\\frac{1}{x}', '\\sin(2x)', '\\sqrt{x}'])
  })

  it('refuses blocks it cannot draw safely, saying why', () => {
    expect(bad('{"fn": ["x^2"]')).toMatch(/JSON/)
    expect(bad({ fn: [] })).toMatch(/fn/)
    expect(bad({ fn: ['x', 'x', 'x', 'x'] })).toMatch(/3/)
    expect(bad({ fn: [42] })).toMatch(/fn/)
    const five = Object.fromEntries('abcdf'.split('').map((k) => [k, { min: 0, max: 1, value: 0 }]))
    expect(bad({ fn: ['x'], params: five })).toMatch(/4/)
    for (const name of ['x', 'e', 'i', 'ab'])
      expect(bad({ fn: ['x'], params: { [name]: { min: 0, max: 1, value: 0 } } })).toMatch(name)
    expect(bad({ fn: ['x'], params: { a: { min: 1, max: 1, value: 1 } } })).toMatch(/a/)
    expect(bad({ fn: ['x'], params: { a: { min: 0, max: 1, value: 0, step: 0 } } })).toMatch(/a/)
    expect(bad({ fn: ['x'], x: [5, -5] })).toMatch(/x/)
    expect(bad({ fn: ['x'], y: [0, 'big'] })).toMatch(/y/)
    expect(bad({ fn: ['x'], x: [-1e7, 1e7] })).toMatch(/x/)
    // So narrow next to its size that the numbers can't tell the ticks apart.
    expect(bad({ fn: ['x'], x: [1e16, 1e16 + 100] })).toMatch(/x/)
    expect(bad({ fn: ['x'], y: [1e9, 1e9 + 1e-6] })).toMatch(/y/)
    expect(bad({ fn: ['x'], points: Array.from({ length: 9 }, () => [0, 0]) })).toMatch(/8/)
    expect(bad({ fn: ['x'], points: [[0]] })).toMatch(/point/)
    expect(bad('[1, 2]')).toMatch(/object/)
  })
})
