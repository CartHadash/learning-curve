/**
 * Marks a typed maths answer against the teacher's expected answer on the spot, with no model call.
 * Anything it can't decide safely (integrals, limits, unparsable input) is left to Claude ("judge").
 *
 * Compute Engine's own isEqual() gives up on any expression with a variable (2x+2 vs 2(x+1) is
 * "undefined"), so expressions are compared by value instead: numbers directly, and expressions
 * with variables at several sample points. Two different expressions agreeing at all of them by
 * chance is vanishingly unlikely; a clear disagreement at any point means they differ.
 */
import { ComputeEngine } from '@cortex-js/compute-engine'

export type MathVerdict = 'correct' | 'incorrect' | 'judge'

let engine: ComputeEngine | null = null
const ce = (): ComputeEngine => (engine ??= new ComputeEngine())

/** Awkward values on purpose (not 0, 1 or π), inside every common domain (ln, √, 1/x). */
const SAMPLES = [0.37, 0.81, 1.29, 1.73, 2.41, 3.07]

/** "x = 2" or "y=3" → "2", "3": the answer side only. Inequalities and the like are left as they are. */
function answerSide(latex: string): string {
  return latex.trim().replace(/^[a-zA-Z]\s*=\s*/, '')
}

type Value = { re: number; im: number } | null

function valueOf(latex: string, at: Record<string, number>): Value {
  let expr = ce().parse(latex)
  if (Object.keys(at).length)
    expr = expr.subs(Object.fromEntries(Object.entries(at).map(([k, v]) => [k, ce().number(v)])))
  const n = expr.N()
  const re = n.re
  const im = n.im
  return Number.isFinite(re) && Number.isFinite(im) ? { re, im } : null
}

function close(a: { re: number; im: number }, b: { re: number; im: number }): boolean {
  const scale = Math.max(1, Math.abs(a.re), Math.abs(b.re), Math.abs(a.im), Math.abs(b.im))
  return Math.abs(a.re - b.re) <= 1e-9 * scale && Math.abs(a.im - b.im) <= 1e-9 * scale
}

/** Rounds to `sf` significant figures, as a mark scheme would. */
function roundSig(x: number, sf: number): number {
  if (x === 0) return 0
  const p = sf - 1 - Math.floor(Math.log10(Math.abs(x)))
  const f = 10 ** p
  return Math.round(x * f) / f
}

export function checkMathAnswer(
  given: string,
  expected: string,
  opts: { sigFigs?: number } = {}
): MathVerdict {
  const g = answerSide(given)
  const e = answerSide(expected)
  if (!g) return 'incorrect'
  try {
    const gExpr = ce().parse(g)
    const eExpr = ce().parse(e)
    if (!gExpr.isValid || !eExpr.isValid) return 'judge'
    const vars = [...new Set([...gExpr.unknowns, ...eExpr.unknowns])]

    if (!vars.length) {
      const gv = valueOf(g, {})
      const ev = valueOf(e, {})
      if (!gv || !ev) return 'judge'
      if (opts.sigFigs) {
        if (gv.im || ev.im) return 'judge'
        return roundSig(gv.re, opts.sigFigs) === roundSig(ev.re, opts.sigFigs)
          ? 'correct'
          : 'incorrect'
      }
      return close(gv, ev) ? 'correct' : 'incorrect'
    }

    // Variables: compare at sample points, each variable getting a different value.
    let compared = 0
    for (let i = 0; i < SAMPLES.length; i++) {
      const at = Object.fromEntries(vars.map((v, j) => [v, SAMPLES[(i + j) % SAMPLES.length]]))
      const gv = valueOf(g, at)
      const ev = valueOf(e, at)
      if (!gv || !ev) continue
      if (!close(gv, ev)) return 'incorrect'
      compared++
    }
    // Nothing could be evaluated (an integral, a limit, an unknown function): Claude decides.
    return compared >= 3 ? 'correct' : 'judge'
  } catch {
    return 'judge'
  }
}
