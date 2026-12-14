/**
 * The sand (motion design 2026-12-03): grains that sit in boxes (the step bar's segments, or one
 * box behind the graph), flow when a box fills further, and make way for the pointer, then drift
 * back and come to rest. Plain TypeScript with no DOM, so it is tested on its own; sand/runner.ts
 * draws it on a canvas.
 */

/** A box the grains live in; `fill` (0–1) is how much of its width, from the left, is sand. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
  fill: number
  /**
   * The sand's surface (the lesson's learning curve, new look batch 5): how far down the box, from
   * 0 at its top to 1 at its bottom, the sand begins at `u` (0–1) across it. With it the box is a
   * heap under that line. Its grains keep their places as it fills from the left, and new ones
   * fall in from above rather than run in from the side.
   */
  top?: (u: number) => number
}

/**
 * A place on the graph that shapes the sand round it (living graph design 2026-12-04), in the
 * map's own coordinates: a strong idea gathers a ring, any other idea a looser one (2026-12-06:
 * he saw sand only round the crowded ideas), and a fading one is left in a thinner patch.
 */
export interface Anchor {
  x: number
  y: number
  kind: 'gather' | 'settle' | 'erode'
}

/** How close (px) the pointer comes before grains make way. */
export const REACH = 8
/** Grains slower than this (px/s), and at home, count as still. */
export const REST_SPEED = 0.5

/** The pull towards a grain's place (1/s²) and the drag on it (1/s): a little loose, so it
 * settles with a hint of give. */
const PULL = 40
const DRAG = 10
/** The pointer's push at the centre of its reach (px/s²). */
const PUSH = 5000
/** A grain closer than this (px) to its place counts as home. */
const HOME = 0.5
/** New grains wait up to this long (s) at the box's left edge, so they run in one after another. */
const MAX_WAIT = 0.5
const STEP = 1 / 60

/** A strong idea draws in the grains this near (map px) onto a ring this wide, give or take. The
 * graph's sand is sparse (about one grain per 1000 px²), so the reach is wide enough to fill it. */
const GATHER_REACH = 96
const RING = 18
const RING_SPREAD = 3
/** Any other idea draws in the grains this near onto a looser ring, give or take a little more. */
const SETTLE_REACH = 80
const SETTLE_SPREAD = 7
/** A fading idea's thinner patch: about this share of the grains this near find homes just
 * outside it; the rest stay. */
const ERODE_REACH = 64
const ERODE_SHARE = 0.6
/** Grains whose home moved set off within this long (s), so the shapes form over about 2 s. */
const SETTLE_WAIT = 0.6
/** A ripple: how fast its ring runs out (px/s), how far, how hard it pushes, how wide it is. */
const RIPPLE_SPEED = 260
const RIPPLE_REACH = 120
const RIPPLE_PUSH = 3200
const RIPPLE_BAND = 10
/** A drag's wake: grains this near the pointer are carried along by this much of its move. */
const STIR_REACH = 24
const STIR_CARRY = 6
/** The faint wander: how far each grain's home sways (px), at its own slow pace. */
const DRIFT = 1.2
/** Slower than this (px/s) and this near home: only the drift is moving it. */
const CALM_SPEED = 4
const CALM_NEAR = 3

interface Grain {
  x: number
  y: number
  vx: number
  vy: number
  /** Its place within the filled part of its box, as fractions of the width and height. */
  u: number
  v: number
  box: number
  r: number
  tone: number
  /** Seconds left before it starts moving (new grains running in). */
  wait: number
  /** Its home while an anchor holds it (a ring place, or just outside a thin patch). */
  ax?: number
  ay?: number
  /** Which ring holds it, if any: a strong idea's (drawn darker, so it shows in sparse sand) or
   * another idea's looser one (a step lighter). */
  ring?: 'gather' | 'settle'
  /** Its drift's phase and pace. */
  ph: number
  pace: number
}

/** A small seeded random generator (mulberry32), so the same seed lays the same grains. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const wrap = (a: number, m: number): number => ((a % m) + m) % m
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))

/** New grains of a heap start this far (px) over the top of their box, out of sight. */
const ABOVE = 4

/** How much of a box is sand: its filled part, or the part of that under its surface line. */
function share(b: Box): number {
  const fill = clamp01(b.fill)
  if (!b.top) return fill
  const N = 24
  let sum = 0
  for (let i = 0; i < N; i++) sum += 1 - clamp01(b.top(((i + 0.5) / N) * fill))
  return (sum / N) * fill
}

export class SandField {
  private boxes: Box[] = []
  private list: Grain[] = []
  private density: number
  private maxGrains: number
  /** Multiplies every grain's radius: a small bar fills with fewer, larger grains. */
  private readonly grainSize: number
  /** How close (px) the pointer comes before grains make way. */
  private readonly reach: number
  /** How full each box was at the last placing: a heap's new grains land beyond it. */
  private fills: number[] = []
  private readonly rand: () => number
  private pointer: { x: number; y: number } | null = null
  private anchors: Anchor[] = []
  private ripples: Array<{ x: number; y: number; t: number }> = []
  private drifting = false
  private clock = 0
  /** When the drift began: it starts from where each grain is, with no jump. */
  private driftFrom = 0

  constructor(opts: {
    boxes: Box[]
    density: number
    seed?: number
    maxGrains: number
    grainSize?: number
    reach?: number
  }) {
    this.density = opts.density
    this.maxGrains = opts.maxGrains
    this.grainSize = opts.grainSize ?? 1
    this.reach = opts.reach ?? REACH
    this.rand = random(opts.seed ?? 1)
    this.place(opts.boxes, true)
  }

  /** New boxes or fills: grains flow towards their new places, and new grains run in. */
  setBoxes(boxes: Box[]): void {
    this.place(boxes, false)
  }

  /** More or fewer grains to the px² (the learner's sand amount); the next setBoxes applies it. */
  setDensity(density: number): void {
    this.density = density
  }

  private place(boxes: Box[], settled: boolean): void {
    const before = this.fills
    this.boxes = boxes
    this.fills = boxes.map((b) => clamp01(b.fill))
    const wanted = boxes.map((b) =>
      Math.round(Math.max(0, b.w) * Math.max(0, b.h) * share(b) * this.density)
    )
    const total = wanted.reduce((a, n) => a + n, 0)
    const scale = total > this.maxGrains ? this.maxGrains / total : 1
    const target = wanted.map((n) => Math.floor(n * scale))
    const kept: Grain[] = []
    const have = boxes.map(() => 0)
    for (const g of this.list) {
      if (g.box >= boxes.length || have[g.box] >= target[g.box]) continue
      const b = boxes[g.box]
      // A heap that shrank: the grains past its edge, or over its line, go.
      if (b.top && (g.u > this.fills[g.box] || g.v < clamp01(b.top(g.u)))) continue
      have[g.box]++
      kept.push(g)
    }
    boxes.forEach((b, i) => {
      // A heap's new grains land in the part that just filled (or anywhere in it, at first).
      const fill = this.fills[i]
      const from = settled || !b.top || (before[i] ?? 0) >= fill ? 0 : (before[i] ?? 0)
      for (let n = have[i]; n < target[i]; n++) {
        let u = this.rand()
        let v = this.rand()
        if (b.top) {
          // Evenly under the line: try places until one is in the sand.
          u = from + u * (fill - from)
          for (let tries = 0; tries < 24 && v < clamp01(b.top(u)); tries++) {
            u = from + this.rand() * (fill - from)
            v = this.rand()
          }
          const line = clamp01(b.top(u))
          if (v < line) v = line + this.rand() * (1 - line)
        }
        const g: Grain = {
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          u,
          v,
          box: i,
          r: (0.5 + this.rand() * 0.6) * this.grainSize,
          tone: Math.floor(this.rand() * 3),
          wait: 0,
          ph: this.rand() * Math.PI * 2,
          pace: 0.4 + this.rand() * 0.5
        }
        const [hx, hy] = this.home(g)
        if (settled) [g.x, g.y] = [hx, hy]
        else if (b.top) {
          // Falls in from over the box, a little after the others.
          g.x = hx
          g.y = b.y - ABOVE
          g.wait = this.rand() * MAX_WAIT
        } else {
          // Runs in from the box's left edge, a little after the others.
          g.x = b.x
          g.y = hy
          g.wait = this.rand() * MAX_WAIT
        }
        kept.push(g)
      }
    })
    this.list = kept
    if (this.anchors.length) this.applyAnchors(false)
  }

  /** Where a grain's box puts it, before any anchor. */
  private base(g: Grain): [number, number] {
    const b = this.boxes[g.box]
    // A heap's grains stay where they are as it fills; a plain box spreads its grains out.
    return [b.x + g.u * b.w * (b.top ? 1 : clamp01(b.fill)), b.y + g.v * b.h]
  }

  /** Where a grain belongs now: its anchored place or its box place, swaying if drifting. */
  private home(g: Grain): [number, number] {
    let [x, y] = g.ax === undefined || g.ay === undefined ? this.base(g) : [g.ax, g.ay]
    if (this.drifting) {
      const t = this.clock - this.driftFrom
      x += DRIFT * (Math.sin(t * g.pace + g.ph) - Math.sin(g.ph))
      y += DRIFT * (Math.cos(t * g.pace * 0.8 + g.ph) - Math.cos(g.ph))
    }
    return [x, y]
  }

  /**
   * Strong ideas gather the grains near them into a ring and the rest into a looser one; fading
   * ones send some of theirs just outside, leaving a thinner patch (living graph design
   * 2026-12-04, goal 9; evened out 2026-12-06). Only the grains' homes change: the usual pull
   * carries them there.
   */
  setAnchors(anchors: Anchor[]): void {
    this.anchors = anchors
    this.applyAnchors(true)
  }

  private applyAnchors(stagger: boolean): void {
    for (const g of this.list) {
      const b = this.boxes[g.box]
      const [bx, by] = this.base(g)
      let best: Anchor | null = null
      let bestD = Infinity
      for (const a of this.anchors) {
        const d = Math.hypot(bx - a.x, by - a.y)
        const reach =
          a.kind === 'gather' ? GATHER_REACH : a.kind === 'settle' ? SETTLE_REACH : ERODE_REACH
        if (d < reach && d < bestD) [best, bestD] = [a, d]
      }
      const was = g.ax === undefined ? null : [g.ax, g.ay ?? 0]
      // Some grains round a fading idea stay where they are, so the patch thins but isn't bare.
      if (best?.kind === 'erode' && g.v >= ERODE_SHARE) best = null
      g.ring = best?.kind === 'gather' || best?.kind === 'settle' ? best.kind : undefined
      if (!best) {
        g.ax = g.ay = undefined
      } else {
        const angle = bestD > 1e-6 ? Math.atan2(by - best.y, bx - best.x) : g.u * Math.PI * 2
        const r =
          best.kind === 'gather'
            ? RING + (g.v * 2 - 1) * RING_SPREAD
            : best.kind === 'settle'
              ? RING + (g.v * 2 - 1) * SETTLE_SPREAD
              : ERODE_REACH + 1 + bestD * 0.3
        g.ax = Math.min(b.x + b.w, Math.max(b.x, best.x + r * Math.cos(angle)))
        g.ay = Math.min(b.y + b.h, Math.max(b.y, best.y + r * Math.sin(angle)))
      }
      const now = g.ax === undefined ? null : [g.ax, g.ay ?? 0]
      const moved =
        !was !== !now || (was && now && Math.hypot(was[0] - now[0], was[1] - now[1]) > 2)
      if (stagger && moved) g.wait = Math.max(g.wait, this.rand() * SETTLE_WAIT)
    }
  }

  /** One ring running out from (x, y) through the sand, about 120 px, then everything settles. */
  ripple(x: number, y: number): void {
    this.ripples.push({ x, y, t: 0 })
  }

  /** A drag's wake: the grains near (x, y) are carried a little along (dx, dy). */
  stir(x: number, y: number, dx: number, dy: number): void {
    for (const g of this.list) {
      const ex = g.x - x
      const ey = g.y - y
      if (Math.abs(ex) > STIR_REACH || Math.abs(ey) > STIR_REACH) continue
      const k = 1 - Math.hypot(ex, ey) / STIR_REACH
      if (k <= 0) continue
      g.wait = 0
      g.vx += dx * STIR_CARRY * k
      g.vy += dy * STIR_CARRY * k
    }
  }

  /** A faint wander, so a field left alone never quite stops (the graph while it is in front). */
  drift(on: boolean): void {
    if (on && !this.drifting) this.driftFrom = this.clock
    this.drifting = on
  }

  /** Whether the field is drifting. */
  get drifts(): boolean {
    return this.drifting
  }

  /** Nothing but the drift is moving: a slow redraw is enough. */
  calm(): boolean {
    if (this.ripples.length) return false
    const p = this.pointer
    for (const g of this.list) {
      if (g.wait > 0 || Math.abs(g.vx) + Math.abs(g.vy) >= CALM_SPEED) return false
      // A parked mouse holds the grains near it away from home: still, so calm.
      if (p && Math.abs(g.x - p.x) < 2 * this.reach && Math.abs(g.y - p.y) < 2 * this.reach)
        continue
      const [hx, hy] = this.home(g)
      if (Math.abs(g.x - hx) + Math.abs(g.y - hy) >= CALM_NEAR) return false
    }
    return true
  }

  /** Moves the grains on by `dt` seconds; `pointer` is where the mouse is, or null. */
  step(dt: number, pointer: { x: number; y: number } | null): void {
    this.pointer = pointer
    let left = Math.min(Math.max(dt, 0), 0.1)
    while (left > 1e-9) {
      const h = Math.min(left, STEP)
      this.integrate(h, pointer)
      left -= h
    }
  }

  private integrate(h: number, pointer: { x: number; y: number } | null): void {
    this.clock += h
    for (const r of this.ripples) r.t += h
    this.ripples = this.ripples.filter((r) => r.t * RIPPLE_SPEED < RIPPLE_REACH + 3 * RIPPLE_BAND)
    for (const g of this.list) {
      const b = this.boxes[g.box]
      if (g.wait > 0) {
        g.wait = Math.max(0, g.wait - h)
        continue
      }
      const [hx, hy] = this.home(g)
      let ax = PULL * (hx - g.x) - DRAG * g.vx
      let ay = PULL * (hy - g.y) - DRAG * g.vy
      if (pointer) {
        const dx = g.x - pointer.x
        const dy = g.y - pointer.y
        // A cheap box check first: most grains are far from the pointer.
        if (Math.abs(dx) < this.reach && Math.abs(dy) < this.reach) {
          const d = Math.hypot(dx, dy)
          if (d < this.reach) {
            const k = 1 - d / this.reach
            const [nx, ny] = d > 1e-6 ? [dx / d, dy / d] : [g.u < 0.5 ? -1 : 1, 0]
            ax += nx * PUSH * k
            ay += ny * PUSH * k
          }
        }
      }
      for (const r of this.ripples) {
        const front = r.t * RIPPLE_SPEED
        const fade = 1 - front / RIPPLE_REACH
        if (fade <= 0) continue
        const dx = g.x - r.x
        const dy = g.y - r.y
        const d = Math.hypot(dx, dy)
        const off = (d - front) / RIPPLE_BAND
        if (Math.abs(off) > 3 || d < 1e-6) continue
        const push = RIPPLE_PUSH * fade * Math.exp(-off * off)
        ax += (dx / d) * push
        ay += (dy / d) * push
      }
      g.vx += ax * h
      g.vy += ay * h
      g.x += g.vx * h
      g.y += g.vy * h
      // Grains stay inside their own box.
      if (g.x < b.x || g.x > b.x + b.w) {
        g.x = Math.min(b.x + b.w, Math.max(b.x, g.x))
        g.vx = 0
      }
      if (g.y < b.y || g.y > b.y + b.h) {
        g.y = Math.min(b.y + b.h, Math.max(b.y, g.y))
        g.vy = 0
      }
    }
  }

  /** True when nothing moves and nothing will until something changes: drawing can stop. */
  resting(): boolean {
    if (this.drifting || this.ripples.length) return false
    for (const g of this.list) {
      if (g.wait > 0 || Math.hypot(g.vx, g.vy) >= REST_SPEED) return false
      // A parked mouse holds grains still away from home: they rest there until it moves.
      if (this.pointer) continue
      const [hx, hy] = this.home(g)
      if (Math.abs(g.x - hx) >= HOME || Math.abs(g.y - hy) >= HOME) return false
    }
    return true
  }

  grains(): ReadonlyArray<{
    x: number
    y: number
    r: number
    tone: number
    ring?: 'gather' | 'settle'
  }> {
    return this.list
  }

  /** Drops this share of the grains (for a machine that can't keep up), and keeps it lower. */
  shed(fraction: number): void {
    const f = clamp01(fraction)
    this.list = this.list.filter((_, i) => Math.floor((i + 1) * f) === Math.floor(i * f))
    this.density *= 1 - f
    this.maxGrains = Math.min(this.maxGrains, this.list.length)
  }

  /** Moves every grain (and its place) by (dx, dy), wrapping around its box: the backdrop's
   * slower pan. A grain that wraps on one side and not the other jumps home instead of
   * streaking across. */
  shift(dx: number, dy: number): void {
    for (const g of this.list) {
      const b = this.boxes[g.box]
      const fw = b.w * clamp01(b.fill)
      if (fw <= 0 || b.h <= 0) continue
      g.u = wrap(g.u + dx / fw, 1)
      g.v = wrap(g.v + dy / b.h, 1)
      g.x = b.x + wrap(g.x - b.x + dx, fw)
      g.y = b.y + wrap(g.y - b.y + dy, b.h)
      const [hx, hy] = this.base(g)
      if (Math.abs(g.x - hx) > fw / 2 || Math.abs(g.y - hy) > b.h / 2) [g.x, g.y] = [hx, hy]
    }
    if (this.anchors.length) this.applyAnchors(false)
  }
}
