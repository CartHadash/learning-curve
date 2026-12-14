/**
 * Turns a LaTeX expression into a fast function of x and the sliders, for the plot card.
 *
 * Compute Engine reads the LaTeX; we then build the function ourselves as nested closures over
 * its MathJSON tree. Compute Engine's own compile() would generate JavaScript source and run it
 * with `new Function`, which the renderer's Content-Security-Policy (`script-src 'self'`) blocks,
 * and the policy stays as it is. Parts with no x or slider in them are worked out once, by
 * Compute Engine, and kept as numbers.
 */
import { ComputeEngine } from '@cortex-js/compute-engine'

type Fn = (x: number, p: Record<string, number>) => number
type Json = unknown
type Result = { ok: true; f: Fn } | { ok: false; reason: string }

let engine: ComputeEngine | null = null
const ce = (): ComputeEngine => (engine ??= new ComputeEngine())

/**
 * Reads the LaTeX with x and the sliders declared as real numbers, in a scope of its own. Left
 * undeclared, "a(x-h)" reads as a function a applied to x−h, and that guess would stick to the
 * shared engine and break the next formula that uses a.
 */
function parse(source: string, params: string[]): NonNullable<ReturnType<ComputeEngine['parse']>> {
  const engine = ce()
  engine.pushScope()
  try {
    for (const name of ['x', ...params]) engine.declare(name, 'real')
    const expr = engine.parse(source)
    if (!expr) throw new Error('Nothing to read.')
    return expr
  } finally {
    engine.popScope()
  }
}

/** "y = …" and "f(x) = …" are how people write a function; only the right side is drawn. */
const strip = (latex: string): string => latex.replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=\s*/, '')

/** f(x) for one argument. */
const UNARY: Record<string, (v: number) => number> = {
  Negate: (v) => -v,
  Sqrt: Math.sqrt,
  Square: (v) => v * v,
  Abs: Math.abs,
  Exp: Math.exp,
  Ln: Math.log,
  Sin: Math.sin,
  Cos: Math.cos,
  Tan: Math.tan,
  Sec: (v) => 1 / Math.cos(v),
  Csc: (v) => 1 / Math.sin(v),
  Cot: (v) => 1 / Math.tan(v),
  Arcsin: Math.asin,
  Arccos: Math.acos,
  Arctan: Math.atan,
  Sinh: Math.sinh,
  Cosh: Math.cosh,
  Tanh: Math.tanh,
  Floor: Math.floor,
  Ceil: Math.ceil
}

/** The n-th root, real for odd n even when v is negative (∛−8 = −2, as on paper). */
function root(v: number, n: number): number {
  if (v < 0 && Number.isInteger(n) && Math.abs(n % 2) === 1) return -Math.pow(-v, 1 / n)
  return Math.pow(v, 1 / n)
}

/** b^e, with fractional powers of odd denominator real for negative b (x^(1/3), x^(2/3)). */
function power(b: number, e: number): number {
  if (b >= 0 || Number.isInteger(e)) return Math.pow(b, e)
  for (const q of [3, 5, 7, 9]) {
    const p = e * q
    if (Math.abs(p - Math.round(p)) < 1e-9) {
      const r = Math.pow(-b, e)
      return Math.round(p) % 2 === 0 ? r : -r
    }
  }
  return NaN
}

function usesVariables(node: Json, names: ReadonlySet<string>): boolean {
  if (typeof node === 'string') return names.has(node)
  if (Array.isArray(node)) return node.slice(1).some((n) => usesVariables(n, names))
  return false
}

class Unsupported extends Error {}

function build(node: Json, names: ReadonlySet<string>): Fn {
  if (!usesVariables(node, names)) {
    // A constant (a number, π, e, ½, √2…): Compute Engine works it out once.
    const v = ce()
      .box(node as never)
      .N().re
    const c = Number.isFinite(v) ? v : NaN
    return () => c
  }
  if (node === 'x') return (x) => x
  if (typeof node === 'string') return (_x, p) => p[node]
  if (!Array.isArray(node) || typeof node[0] !== 'string') throw new Unsupported('part of it')
  const [head, ...rest] = node as [string, ...Json[]]
  const args = rest.map((n) => build(n, names))
  const [a, b] = args
  switch (head) {
    case 'Add':
      return (x, p) => args.reduce((s, g) => s + g(x, p), 0)
    case 'Multiply':
      return (x, p) => args.reduce((s, g) => s * g(x, p), 1)
    case 'Subtract':
      return (x, p) => a(x, p) - b(x, p)
    case 'Divide':
      return (x, p) => a(x, p) / b(x, p)
    case 'Power':
      return (x, p) => power(a(x, p), b(x, p))
    case 'Root':
      return (x, p) => root(a(x, p), b(x, p))
    case 'Log':
      return b ? (x, p) => Math.log(a(x, p)) / Math.log(b(x, p)) : (x, p) => Math.log10(a(x, p))
  }
  const u = UNARY[head]
  if (u && args.length === 1) return (x, p) => u(a(x, p))
  throw new Unsupported(head)
}

export function compileExpression(latex: string, params: string[]): Result {
  const source = strip(latex)
  if (!source.trim()) return { ok: false, reason: 'The expression is empty.' }
  try {
    const expr = parse(source, params)
    if (!expr.isValid) return { ok: false, reason: `"${latex}" isn't an expression it can read.` }
    const names = new Set(['x', ...params])
    const unknown = expr.unknowns.filter((u) => !names.has(u))
    if (unknown.length)
      return {
        ok: false,
        reason: `"${latex}" uses ${unknown.join(', ')}, which is neither x nor a slider.`
      }
    const g = build(expr.json, names)
    return {
      ok: true,
      f: (x, p) => {
        const v = g(x, p)
        return Number.isFinite(v) ? v : NaN
      }
    }
  } catch (e) {
    return {
      ok: false,
      reason:
        e instanceof Unsupported
          ? `"${latex}" uses ${e.message}, which the plotter can't draw yet.`
          : `"${latex}" isn't an expression it can read.`
    }
  }
}

/** The expression with the sliders' current values put in, for the card's title. */
export function showExpression(latex: string, values: Record<string, number>): string {
  const source = strip(latex)
  try {
    const subs = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, ce().number(v)]))
    return parse(source, Object.keys(values)).subs(subs).latex
  } catch {
    return source
  }
}
