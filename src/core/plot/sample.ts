/**
 * From a function and a view to what the plot card draws: polyline segments that stop at gaps and
 * asymptotes, round numbers for the grid, and a y range that frames the curves.
 */

export type Segment = Array<[number, number]>
export interface View {
  x: [number, number]
  y: [number, number]
}

/**
 * Whether f really runs from (a, fa) to (b, fb) without a gap: halfway values must keep lying
 * between the two ends. Across an asymptote they shoot off (or stop being numbers).
 */
function joined(
  f: (x: number) => number,
  a: number,
  fa: number,
  b: number,
  fb: number,
  depth: number
): boolean {
  const m = (a + b) / 2
  const fm = f(m)
  if (!Number.isFinite(fm)) return false
  const lo = Math.min(fa, fb)
  const hi = Math.max(fa, fb)
  const slack = (hi - lo) * 0.01
  if (fm < lo - slack || fm > hi + slack) return false
  return depth <= 0 || (joined(f, a, fa, m, fm, depth - 1) && joined(f, m, fm, b, fb, depth - 1))
}

/**
 * Evenly spaced samples across the view. A value that isn't a number ends the line. Where two
 * neighbours are visibly apart (more than 5% of the view's height), the points in between are
 * checked: if they don't stay between the two, it is an asymptote and the line breaks there,
 * however coarse the sampling. Values are kept to a band one view-height beyond the view so the
 * drawing never gets enormous numbers.
 */
export function sampleCurve(f: (x: number) => number, view: View, samples: number): Segment[] {
  const [x0, x1] = view.x
  const [y0, y1] = view.y
  const h = y1 - y0
  const lo = y0 - h
  const hi = y1 + h
  const out: Segment[] = []
  let seg: Segment = []
  let prev: [number, number] | null = null
  const close = (): void => {
    if (seg.length > 1) out.push(seg)
    seg = []
  }
  for (let i = 0; i < samples; i++) {
    const x = x0 + ((x1 - x0) * i) / (samples - 1)
    const y = f(x)
    if (!Number.isFinite(y)) {
      close()
      prev = null
      continue
    }
    if (prev && Math.abs(y - prev[1]) > h / 20 && !joined(f, prev[0], prev[1], x, y, 4)) close()
    seg.push([x, Math.min(hi, Math.max(lo, y))])
    prev = [x, y]
  }
  close()
  return out
}

/** Grid values at a round step (1, 2 or 5 × 10ⁿ), about `target` of them across [min, max]. */
export function ticks(min: number, max: number, target = 8): number[] {
  const raw = (max - min) / target
  if (!(raw > 0) || !Number.isFinite(raw)) return []
  const mag = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / mag
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag
  // Far from zero the numbers can no longer tell the steps apart (k++ would stop changing k).
  if (Math.max(Math.abs(min), Math.abs(max)) / step > 1e12) return []
  const out: number[] = []
  for (let k = Math.ceil(min / step); k <= Math.floor(max / step); k++)
    out.push(Number((k * step).toPrecision(12)))
  return out
}

/** A y range framing the curves over x: their middle 90% of values, with a little room. */
export function fitY(fs: Array<(x: number) => number>, x: [number, number]): [number, number] {
  const values: number[] = []
  for (const f of fs)
    for (let i = 0; i <= 200; i++) {
      const y = f(x[0] + ((x[1] - x[0]) * i) / 200)
      if (Number.isFinite(y)) values.push(y)
    }
  if (!values.length) return [-10, 10]
  values.sort((a, b) => a - b)
  const at = (q: number): number =>
    values[Math.min(values.length - 1, Math.floor(q * values.length))]
  // Trim the wildest 5% at each end only when they really are wild (near an asymptote);
  // otherwise frame the whole curve, so where it starts (√x at 0) stays in view.
  const q = [at(0.05), at(0.95)]
  const full = [values[0], values[values.length - 1]]
  let [lo, hi] = full[1] - full[0] > 4 * (q[1] - q[0]) ? q : full
  if (hi - lo < 1e-9) return [lo - 1, hi + 1]
  // The x-axis close by is worth showing: it is where a reader looks for roots.
  if (lo > 0 && lo < 0.25 * (hi - lo)) lo = 0
  if (hi < 0 && -hi < 0.25 * (hi - lo)) hi = 0
  const pad = (hi - lo) * 0.1
  return [lo - pad, hi + pad]
}
