import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import katex from 'katex'
import { useTranslation } from 'react-i18next'
import type { PlotSpec } from '../../../core/plot/spec'
import { compileExpression, showExpression } from '../../../core/plot/evaluate'
import { fitY, sampleCurve, ticks, type View } from '../../../core/plot/sample'
import { Slider } from '../components/Slider'
import './plot.css'

/** Width used until the card can measure itself (and in tests). */
const FALLBACK_W = 640
const ASPECT = 0.625
const MIN_SPAN = 1e-6
const MAX_SPAN = 1e6
/** Tick labels closer than this to the frame would be cut in half. */
const EDGE = 14

const decimalsOf = (step: number, cap = 4): number =>
  Math.min(cap, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)))
/** A tick value with as many decimals as its step needs, and a real minus sign. */
const fmt = (v: number, step: number): string =>
  v.toFixed(decimalsOf(step, 10)).replaceAll('-', '−')

function pathOf(
  seg: Array<[number, number]>,
  px: (x: number, y: number) => [number, number]
): string {
  return seg
    .map(([x, y], i) => {
      const [a, b] = px(x, y)
      return `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`
    })
    .join('')
}

/**
 * An interactive graph from a `plot` block (final-version design §9): the formulas with the
 * sliders' values put in, a grid with labelled axes, the curves in the subject colour (the second
 * and third dashed, so they stay apart without colour), drag to pan, wheel or pinch to zoom,
 * Reset view, sliders, a dot with coordinates under the pointer, and the points Claude listed.
 */
export function PlotCard({ spec }: { spec: PlotSpec }): JSX.Element {
  const { t: tr } = useTranslation()
  const names = Object.keys(spec.params)
  const fns = useMemo(
    () =>
      spec.fn.map((latex) => {
        const r = compileExpression(latex, Object.keys(spec.params))
        return r.ok ? r.f : () => NaN
      }),
    [spec]
  )
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(Object.entries(spec.params).map(([k, p]) => [k, p.value]))
  )
  const start = useMemo<View>(() => {
    const initial = Object.fromEntries(Object.entries(spec.params).map(([k, p]) => [k, p.value]))
    return {
      x: spec.x,
      y:
        spec.y ??
        fitY(
          fns.map((f) => (x: number) => f(x, initial)),
          spec.x
        )
    }
  }, [spec, fns])
  const [view, setView] = useState<View>(start)
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const [width, setWidth] = useState(FALLBACK_W)
  const boxRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{ x: number; y: number; view: View } | null>(null)
  const W = width
  const H = Math.round(width * ASPECT)

  // The card follows the column's width.
  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width)
      if (w > 0) setWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /** Pointer position in plot coordinates. */
  const toPlot = (clientX: number, clientY: number, v: View): { x: number; y: number } => {
    const r = svgRef.current!.getBoundingClientRect()
    const w = r.width || W
    const h = r.height || H
    return {
      x: v.x[0] + ((clientX - r.left) / w) * (v.x[1] - v.x[0]),
      y: v.y[1] - ((clientY - r.top) / h) * (v.y[1] - v.y[0])
    }
  }

  // Zoom about the pointer. A native listener, because React's wheel listener is passive and the
  // page must not scroll while he zooms; a trackpad pinch arrives as a wheel with ctrlKey.
  const viewRef = useRef(view)
  useEffect(() => {
    viewRef.current = view
  })
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const v = viewRef.current
      const at = toPlot(e.clientX, e.clientY, v)
      const k = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.002))
      // Never so narrow that the numbers can't tell the ticks apart, on either axis.
      const tooNarrow = (r: [number, number], c: number): boolean =>
        (r[1] - r[0]) * k < Math.max(MIN_SPAN, Math.abs(c) * 1e-9)
      const span = v.x[1] - v.x[0]
      if (k < 1 && (tooNarrow(v.x, at.x) || tooNarrow(v.y, at.y))) return
      if (k > 1 && span * k > MAX_SPAN) return
      setView({
        x: [at.x - (at.x - v.x[0]) * k, at.x + (v.x[1] - at.x) * k],
        y: [at.y - (at.y - v.y[0]) * k, at.y + (v.y[1] - at.y) * k]
      })
    }
    svg.addEventListener('wheel', wheel, { passive: false })
    return () => svg.removeEventListener('wheel', wheel)
    // toPlot reads only refs and the measured size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, H])

  const px = (x: number, y: number): [number, number] => [
    ((x - view.x[0]) / (view.x[1] - view.x[0])) * W,
    H - ((y - view.y[0]) / (view.y[1] - view.y[0])) * H
  ]
  const samples = Math.min(800, Math.max(200, W))
  const paths = fns.map((f) =>
    sampleCurve((x) => f(x, values), view, samples).map((seg) => pathOf(seg, px))
  )
  const xs = ticks(view.x[0], view.x[1])
  const ys = ticks(view.y[0], view.y[1], 6)
  // The axes sit at 0 when it's in view, otherwise along the edge.
  const [ax, ay] = px(0, 0)
  const axisY = Math.min(H - 6, Math.max(14, ay))
  const axisX = Math.min(W - 6, Math.max(6, ax))

  // What the pointer reads: the curve nearest the pointer at its x.
  let readout: { x: number; y: number; curve: number } | null = null
  if (hover) {
    fns.forEach((f, i) => {
      const y = f(hover.x, values)
      if (Number.isFinite(y) && (!readout || Math.abs(y - hover.y) < Math.abs(readout.y - hover.y)))
        readout = { x: hover.x, y, curve: i }
    })
  }
  const shown = readout as { x: number; y: number; curve: number } | null
  // Two decimals, or more when zoomed in far enough that two can't tell points apart.
  const places = Math.max(2, decimalsOf((view.x[1] - view.x[0]) / 100, 10))

  return (
    <figure className="plot-card">
      <figcaption className="plot-title">
        {spec.fn.map((latex, i) => (
          <span key={i} className="plot-formula" data-curve={i}>
            {spec.fn.length > 1 && <i className="plot-swatch" aria-hidden="true" />}
            <span
              dangerouslySetInnerHTML={{
                __html: katex.renderToString(showExpression(latex, values), {
                  throwOnError: false,
                  strict: 'ignore'
                })
              }}
            />
          </span>
        ))}
        <button className="btn btn-quiet plot-reset" onClick={() => setView(start)}>
          {tr('lesson.plot.reset_view')}
        </button>
      </figcaption>
      <div className="plot-box" ref={boxRef}>
        <svg
          ref={svgRef}
          className="plot-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={tr('lesson.plot.graph_of', { fns: spec.fn.join(', ') })}
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, view }
            e.currentTarget.setPointerCapture?.(e.pointerId)
          }}
          onPointerUp={() => {
            drag.current = null
          }}
          onPointerLeave={() => setHover(null)}
          onPointerMove={(e) => {
            const d = drag.current
            if (d) {
              const r = e.currentTarget.getBoundingClientRect()
              const dx = ((e.clientX - d.x) / (r.width || W)) * (d.view.x[1] - d.view.x[0])
              const dy = ((e.clientY - d.y) / (r.height || H)) * (d.view.y[1] - d.view.y[0])
              setView({
                x: [d.view.x[0] - dx, d.view.x[1] - dx],
                y: [d.view.y[0] + dy, d.view.y[1] + dy]
              })
              setHover(null)
            } else setHover(toPlot(e.clientX, e.clientY, view))
          }}
        >
          <g className="plot-grid">
            {xs.map((t) => (
              <line key={`x${t}`} x1={px(t, 0)[0]} x2={px(t, 0)[0]} y1={0} y2={H} />
            ))}
            {ys.map((t) => (
              <line key={`y${t}`} x1={0} x2={W} y1={px(0, t)[1]} y2={px(0, t)[1]} />
            ))}
          </g>
          <g className="plot-axes">
            <line x1={0} x2={W} y1={axisY} y2={axisY} />
            <line x1={axisX} x2={axisX} y1={0} y2={H} />
          </g>
          <g className="plot-labels">
            {xs.map((t) =>
              t === 0 || px(t, 0)[0] < EDGE || px(t, 0)[0] > W - EDGE ? null : (
                <text key={`x${t}`} className="plot-tick-x" x={px(t, 0)[0]} y={axisY - 5}>
                  {fmt(t, xs[1] - xs[0] || 1)}
                </text>
              )
            )}
            {ys.map((t) =>
              t === 0 || px(0, t)[1] < EDGE || px(0, t)[1] > H - EDGE ? null : (
                <text
                  key={`y${t}`}
                  className="plot-tick-y"
                  x={axisX + (axisX > W - 40 ? -5 : 5)}
                  y={px(0, t)[1] + 4}
                  textAnchor={axisX > W - 40 ? 'end' : 'start'}
                >
                  {fmt(t, ys[1] - ys[0] || 1)}
                </text>
              )
            )}
          </g>
          {paths.map((segs, i) =>
            segs.map((d, j) => (
              <path key={`${i}-${j}`} className="plot-curve" data-curve={i} d={d} />
            ))
          )}
          {spec.points.map((p, i) => {
            const [x, y] = px(p.x, p.y)
            if (x < -10 || x > W + 10 || y < -10 || y > H + 10) return null
            return (
              <g key={i} className="plot-point">
                <circle cx={x} cy={y} r={4} />
                {p.label && (
                  <text x={x + 7} y={y - 7}>
                    {p.label}
                  </text>
                )}
              </g>
            )
          })}
          {shown && (
            <g className="plot-hover" data-curve={shown.curve}>
              <circle cx={px(shown.x, shown.y)[0]} cy={px(shown.x, shown.y)[1]} r={4} />
            </g>
          )}
        </svg>
        {shown && (
          <span className="plot-readout">
            {`(${shown.x.toFixed(places)}, ${shown.y.toFixed(places)})`.replaceAll('-', '−')}
          </span>
        )}
      </div>
      {names.length > 0 && (
        <div className="plot-sliders">
          {names.map((k) => {
            const p = spec.params[k]
            const label = `${k} = ${values[k].toFixed(decimalsOf(p.step)).replace('-', '−')}`
            return (
              <label key={k} className="plot-slider">
                <span>{label}</span>
                <Slider
                  aria-label={label}
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={values[k]}
                  onChange={(e) => setValues((v) => ({ ...v, [k]: Number(e.target.value) }))}
                />
              </label>
            )
          })}
        </div>
      )}
    </figure>
  )
}

export default PlotCard
