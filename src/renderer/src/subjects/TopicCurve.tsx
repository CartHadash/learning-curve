import type { JSX } from 'react'

const W = 52
const H = 24
const STEPS = 24

/** A point on the learning curve (slow start, steep middle, flat top), `u` from 0 to 1. */
function at(u: number): [number, number] {
  const k = 1 - u
  const x = k * k * k * 2 + 3 * k * k * u * 24 + 3 * k * u * u * 26 + u * u * u * (W - 3)
  const y = k * k * k * (H - 3) + 3 * k * k * u * (H - 3) + 3 * k * u * u * 3 + u * u * u * 3
  return [x, y]
}

const line = (to: number): string =>
  Array.from({ length: to + 1 }, (_, i) => at(i / STEPS))
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('')

/**
 * How well a topic is known, as the app's own learning curve: the whole curve faint, the part he
 * has climbed inked, and the dot where he stands. With no score yet the dot waits at the start.
 */
export function TopicCurve({ score }: { score: number | null }): JSX.Element {
  const step = score === null ? 0 : Math.max(1, Math.round(score * STEPS))
  const [cx, cy] = at(step / STEPS)
  return (
    <svg className="topic-curve" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path className="topic-curve-way" d={line(STEPS)} />
      {step > 0 && <path className="topic-curve-ink" d={line(step)} />}
      <circle className="topic-curve-dot" cx={cx} cy={cy} r={score === null ? 1.6 : 2.2} />
    </svg>
  )
}
