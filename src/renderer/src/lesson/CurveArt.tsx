import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import type { PlanNode } from '../../../core/types'
import type { CurveLayout } from './curveGeometry'
import { stepStands } from './useCurve'

/** The dot rides a strand for this long (ms), easing out: quick to leave, slow to arrive. */
const RIDE = { duration: 900, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' } as const

const still = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The lesson's curve, drawn in ink (final look chosen 2026-12-12; branching since run 2). One
 * stroke that splits into strands where ideas run side by side and joins where a step needs
 * them. The part he has travelled is solid ink in his colours; a strand that leads to a step he
 * may start is a thin solid line; the rest is a dotted trace. A step is a ring: thick once done,
 * thin while it waits. The one solid dot is him. It glows, grows a little with each right answer
 * in the step, rides the stroke when the lesson moves on, and flashes when a step is finished.
 * Drawn upright, as a tree that grows from the bottom up (fix run B): small at the left of the
 * lesson, larger in its panel and in the full-window map.
 */
export function CurveArt(props: {
  plan: readonly PlanNode[]
  frame: { width: number; height: number }
  layout: CurveLayout
  /** The stroke's width and a ring's radius, in pixels. */
  stroke: number
  ring: number
  /** Right answers so far in the step he is on. */
  rights?: number
  /** The step the pointer or the keyboard is on: its branch lights up and the rest dims. */
  lit?: string | null
  /** Strokes draw themselves in when the drawing appears (the map), the root first. */
  draw?: boolean
}): JSX.Element {
  const { plan, frame, layout } = props
  const id = useId()
  const stands = stepStands(plan)
  const status = new Map(plan.map((p) => [p.id, p.status]))
  // How far up the tree each step is.
  const far = (id: string): number => -(layout.points.get(id)?.y ?? 0)

  // Where the dot is: on the step he is on; at the end once everything is done; before the
  // first step until the lesson has begun.
  const current = plan.find((p) => p.status === 'current')
  const allDone = plan.length > 0 && plan.every((p) => p.status === 'done')
  const last = allDone ? plan.reduce((a, b) => (far(b.id) >= far(a.id) ? b : a)) : undefined
  const on = current?.id ?? last?.id ?? null
  const at = (on && layout.points.get(on)) || layout.start

  // The dot rides the strand between the step it left and the one it is on now.
  const dot = useRef<HTMLElement>(null)
  const was = useRef<string | null>(on)
  useLayoutEffect(() => {
    const from = was.current
    was.current = on
    const el = dot.current
    if (!el || !on || !from || from === on || still() || typeof el.animate !== 'function') return
    const forward = layout.strands.find((s) => s.from === from && s.to === on)
    const back = layout.strands.find((s) => s.from === on && s.to === from)
    const path = forward?.along ?? (back ? [...back.along].reverse() : null)
    if (!path) return
    el.animate(
      path.map((p) => ({ translate: `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px` })),
      RIDE
    )
    // Only a move of the dot starts a ride; a new size redraws it in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])

  // A step finished, or a right answer: one flash or one ripple, never on first sight.
  const done = plan.filter((p) => p.status === 'done').length
  const rights = Math.max(0, props.rights ?? 0)
  const answered = `${on}:${rights}`
  const [first] = useState({ done, answered })
  const flash = done > first.done ? done : 0
  const ripple = rights > 0 && answered !== first.answered ? answered : null

  // The lit step's branch: the step and every step it grew from.
  const branch = new Set<string>()
  if (props.lit) {
    const walk = [props.lit]
    while (walk.length) {
      const idNow = walk.pop()!
      if (branch.has(idNow)) continue
      branch.add(idNow)
      for (const st of layout.strands) if (st.to === idNow && st.from) walk.push(st.from)
    }
  }
  // The order strokes draw themselves in: by how far from the root they end.
  const reach = [...new Set(layout.strands.map((st) => Math.round(far(st.to))))].sort(
    (a, b) => a - b
  )
  const turnOf = (id: string): number => reach.indexOf(Math.round(far(id)))

  return (
    <span
      className="curve-art"
      data-draw={props.draw || undefined}
      data-focus={branch.size > 0 || undefined}
      style={
        {
          width: frame.width,
          height: frame.height,
          '--stroke': `${props.stroke}px`
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <svg width={frame.width} height={frame.height} viewBox={`0 0 ${frame.width} ${frame.height}`}>
        <defs>
          <linearGradient
            id={id}
            gradientUnits="userSpaceOnUse"
            x1="0"
            x2="0"
            y1={frame.height * 0.94}
            y2={frame.height * 0.06}
          >
            <stop offset="0" className="ink-a" />
            <stop offset="1" className="ink-b" />
          </linearGradient>
        </defs>
        {layout.strands.map((s) => {
          const to = status.get(s.to)
          const from = s.from === null ? 'done' : status.get(s.from)
          const state =
            from === 'done' && to !== 'todo'
              ? 'inked'
              : from === 'done' && stands.get(s.to) === 'open'
                ? 'open'
                : 'ahead'
          return (
            <path
              key={`${s.from ?? ''}>${s.to}`}
              className="strand"
              d={s.d}
              // Counted as 1 long, so a stroke can draw itself in; the dots ahead keep real pixels.
              pathLength={state === 'ahead' ? undefined : 1}
              data-state={state}
              data-lit={branch.has(s.to) || undefined}
              style={props.draw ? ({ '--turn': turnOf(s.to) } as CSSProperties) : undefined}
              stroke={state === 'inked' ? `url(#${id})` : undefined}
            />
          )
        })}
        {plan.map((p) => {
          const point = layout.points.get(p.id)
          if (!point || p.id === on) return null
          return (
            <circle
              key={p.id}
              className="step-ring"
              data-state={stands.get(p.id)}
              data-lit={branch.has(p.id) || undefined}
              style={props.draw ? ({ '--turn': turnOf(p.id) } as CSSProperties) : undefined}
              cx={point.x}
              cy={point.y}
              r={props.ring}
            />
          )
        })}
      </svg>
      <i
        className="curve-dot"
        ref={dot}
        data-idle={!current || undefined}
        style={
          {
            translate: `${at.x.toFixed(1)}px ${at.y.toFixed(1)}px`,
            '--rights': Math.min(rights, 4)
          } as CSSProperties
        }
      >
        {flash > 0 && <b className="curve-flash" key={`f${flash}`} />}
        {ripple && <b className="curve-ripple" key={`r${ripple}`} />}
      </i>
    </span>
  )
}
