/**
 * The `plot` block Claude writes in a lesson (final-version design §9): which functions to draw,
 * the sliders for their parameters, the starting view and any key points. Everything is checked
 * here so the card only ever gets something it can draw.
 */

export interface PlotParam {
  min: number
  max: number
  value: number
  step: number
}

export interface PlotSpec {
  /** 1–3 LaTeX expressions in x. */
  fn: string[]
  /** Up to 4 sliders, by their one-letter names. */
  params: Record<string, PlotParam>
  /** The starting view. */
  x: [number, number]
  /** Null: fit the curves. */
  y: [number, number] | null
  /** Points Claude wants marked, never found automatically. */
  points: Array<{ x: number; y: number; label?: string }>
}

export const MAX_FUNCTIONS = 3
export const MAX_PARAMS = 4
export const MAX_POINTS = 8
/** Wider views are almost certainly a mistake and would make the ticks meaningless. */
const MAX_SPAN = 1e6
const DEFAULT_X: [number, number] = [-10, 10]
/** Names the expressions already use for something else. */
const RESERVED = new Set(['x', 'e', 'i'])

type Result = { ok: true; spec: PlotSpec } | { ok: false; reason: string }

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function range(v: unknown, name: string): [number, number] | string {
  if (!Array.isArray(v) || v.length !== 2 || !finite(v[0]) || !finite(v[1]))
    return `${name} must be two numbers, [min, max].`
  if (v[0] >= v[1]) return `${name} must go from a smaller number to a larger one.`
  if (v[1] - v[0] > MAX_SPAN) return `${name} is too wide to draw.`
  if (v[1] - v[0] < Math.max(Math.abs(v[0]), Math.abs(v[1])) * 1e-9)
    return `${name} is too narrow, next to how large its numbers are, to draw.`
  return [v[0], v[1]]
}

export function parsePlotSpec(text: string): Result {
  let data: unknown
  try {
    // LaTeX inside JSON needs doubled backslashes, and a single one is easy to forget: "\frac"
    // would silently become a form feed and "rac". A lone backslash before a letter is always
    // LaTeX here, so it is doubled before reading.
    data = JSON.parse(text.replace(/(?<!\\)\\(?=[a-zA-Z])/g, '\\\\'))
  } catch {
    return { ok: false, reason: 'The block is not valid JSON.' }
  }
  if (!isObject(data)) return { ok: false, reason: 'The block must be a JSON object.' }

  const fn = data.fn
  if (!Array.isArray(fn) || !fn.length || fn.some((f) => typeof f !== 'string' || !f.trim()))
    return { ok: false, reason: 'fn must list at least one expression.' }
  if (fn.length > MAX_FUNCTIONS)
    return { ok: false, reason: `At most ${MAX_FUNCTIONS} functions in one plot.` }

  const params: Record<string, PlotParam> = {}
  if (data.params !== undefined) {
    if (!isObject(data.params)) return { ok: false, reason: 'params must be an object.' }
    const entries = Object.entries(data.params)
    if (entries.length > MAX_PARAMS)
      return { ok: false, reason: `At most ${MAX_PARAMS} sliders in one plot.` }
    for (const [name, p] of entries) {
      if (!/^[a-zA-Z]$/.test(name) || RESERVED.has(name))
        return {
          ok: false,
          reason: `"${name}" can't be a slider: use one letter other than x, e or i.`
        }
      if (!isObject(p) || !finite(p.min) || !finite(p.max) || !finite(p.value))
        return { ok: false, reason: `The slider ${name} needs numbers for min, max and value.` }
      if (p.min >= p.max) return { ok: false, reason: `The slider ${name} needs min below max.` }
      if (p.step !== undefined && (!finite(p.step) || p.step <= 0))
        return { ok: false, reason: `The slider ${name} needs a step above 0.` }
      params[name] = {
        min: p.min,
        max: p.max,
        value: Math.min(p.max, Math.max(p.min, p.value)),
        step: p.step ?? (p.max - p.min) / 100
      }
    }
  }

  const x = data.x === undefined ? DEFAULT_X : range(data.x, 'x')
  if (typeof x === 'string') return { ok: false, reason: x }
  const y = data.y === undefined || data.y === null ? null : range(data.y, 'y')
  if (typeof y === 'string') return { ok: false, reason: y }

  const points: PlotSpec['points'] = []
  if (data.points !== undefined) {
    if (!Array.isArray(data.points)) return { ok: false, reason: 'points must be a list.' }
    if (data.points.length > MAX_POINTS)
      return { ok: false, reason: `At most ${MAX_POINTS} marked points.` }
    for (const p of data.points) {
      if (!Array.isArray(p) || !finite(p[0]) || !finite(p[1]))
        return { ok: false, reason: 'Each point must be [x, y] or [x, y, "label"].' }
      points.push(
        typeof p[2] === 'string' ? { x: p[0], y: p[1], label: p[2] } : { x: p[0], y: p[1] }
      )
    }
  }

  return { ok: true, spec: { fn: fn as string[], params, x, y, points } }
}
