import { afterEach, describe, expect, it, vi } from 'vitest'
import { compileExpression, showExpression } from '../../src/core/plot/evaluate'

const fOf = (
  latex: string,
  params: string[] = []
): ((x: number, p?: Record<string, number>) => number) => {
  const r = compileExpression(latex, params)
  if (!r.ok) throw new Error(`expected ok, got: ${r.reason}`)
  return (x, p = {}) => r.f(x, p)
}
const near = (a: number, b: number): void => expect(a).toBeCloseTo(b, 9)

describe('compileExpression', () => {
  it("evaluates the design's example with its sliders", () => {
    const f = fOf('a x^2 + b x + c', ['a', 'b', 'c'])
    near(f(2, { a: 1, b: 1, c: 0 }), 6)
    near(f(-1, { a: 2, b: 0, c: 3 }), 5)
  })

  it('knows the functions IB uses', () => {
    near(fOf('\\sin(2x)')(1), Math.sin(2))
    near(fOf('e^{-x^2}')(1), Math.exp(-1))
    near(fOf('\\frac{1}{x}')(4), 0.25)
    near(fOf('|x|')(-3), 3)
    near(fOf('\\sqrt[3]{x}')(-8), -2)
    near(fOf('x^{1/3}')(-8), -2)
    near(fOf('\\log_{10} x')(1000), 3)
    near(fOf('\\ln x')(Math.E), 1)
    near(fOf('\\pi x')(2), 2 * Math.PI)
    near(fOf('\\cos^2 x')(1), Math.cos(1) ** 2)
    near(fOf('\\arctan x')(1), Math.PI / 4)
    near(fOf('2^x')(10), 1024)
    near(fOf('\\frac{x^2-1}{x-1}')(3), 4)
  })

  it('a slider next to a bracket multiplies it, and that never leaks into the next formula', async () => {
    // A fresh engine, as when the app starts: nothing has told it yet that a is a number.
    vi.resetModules()
    const { compileExpression: fresh } = await import('../../src/core/plot/evaluate')
    const at = (latex: string, params: string[], x: number, p: Record<string, number>): number => {
      const r = fresh(latex, params)
      if (!r.ok) throw new Error(r.reason)
      return r.f(x, p)
    }
    // a(x-h)^2 + k is a times (x-h)², not a function a, and not (a(x-h))².
    near(at('a(x-h)^2 + k', ['a', 'h', 'k'], 3, { a: 2, h: 1, k: 1 }), 9)
    near(at('a \\cdot (x-h)^2 + k', ['a', 'h', 'k'], 3, { a: 2, h: 1, k: 1 }), 9)
    near(at('a\\cdot x', ['a'], 3, { a: 2 }), 6)
    near(at('x(x-1)', [], 3, {}), 6)
  })

  it('is NaN where the function is not defined', () => {
    expect(fOf('\\sqrt{x}')(-1)).toBeNaN()
    expect(fOf('\\ln x')(-1)).toBeNaN()
    expect(fOf('\\frac{1}{x}')(0)).toBeNaN()
    expect(fOf('\\sqrt{a-x^2}', ['a'])(0, { a: -1 })).toBeNaN()
  })

  it('accepts y = and f(x) = in front', () => {
    near(fOf('y = x^2')(3), 9)
    near(fOf('f(x)=x^2')(3), 9)
  })

  it('refuses symbols that are neither x nor a slider, and nonsense', () => {
    const t = compileExpression('x + t', [])
    expect(t.ok).toBe(false)
    if (!t.ok) expect(t.reason).toContain('t')
    expect(compileExpression('\\frac{', []).ok).toBe(false)
    expect(compileExpression('', []).ok).toBe(false)
  })
})

describe('without eval (the renderer forbids it)', () => {
  const real = globalThis.Function
  afterEach(() => {
    globalThis.Function = real
  })

  it('still starts Compute Engine, compiles and evaluates', async () => {
    globalThis.Function = function () {
      throw new EvalError('blocked by the content security policy')
    } as unknown as FunctionConstructor
    // A fresh copy of the module, so its engine is created while eval is blocked.
    vi.resetModules()
    const fresh = await import('../../src/core/plot/evaluate')
    const r = fresh.compileExpression('a\\sin(x) + x^2', ['a'])
    expect(r.ok).toBe(true)
    if (r.ok) near(r.f(1, { a: 2 }), 2 * Math.sin(1) + 1)
  })
})

describe('showExpression', () => {
  it('puts the slider values into the expression', () => {
    const shown = showExpression('a x^2 + b x', { a: 1, b: -2.5 })
    expect(shown).toContain('2.5')
    expect(shown).not.toMatch(/\ba\b|\\?b\s?x/)
  })
})
