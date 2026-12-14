/**
 * The maths behind panning and zooming the graph view. A view maps a point of the laid-out graph
 * (the "world") to the screen: screen = world × k + (x, y). Pure functions, so they're tested on
 * their own and the component only keeps a View in state.
 */

import { DEFAULT_VIEW } from '../../../core/graph/view-settings'

export interface View {
  x: number
  y: number
  k: number
}

export const MIN_K = 0.2
export const MAX_K = 4
/** Fitting never blows a small graph up beyond this. */
const FIT_MAX_K = 1.5

const clampK = (k: number, max = MAX_K): number => Math.min(max, Math.max(MIN_K, k))

/** Zooms by `factor`, keeping the world point under the screen point `at` where it is. */
export function zoomAt(v: View, factor: number, at: { x: number; y: number }): View {
  const k = clampK(v.k * factor)
  const wx = (at.x - v.x) / v.k
  const wy = (at.y - v.y) / v.k
  return { k, x: at.x - wx * k, y: at.y - wy * k }
}

/**
 * The view that shows all these points, centred, as large as fits (within limits). `labelW` is
 * the width on screen of the label beside the rightmost point: labels sit to the right of their
 * dots, so the dots and that label together are centred, not the dots alone.
 */
export function fitView(
  points: Array<{ x: number; y: number }>,
  size: { w: number; h: number },
  pad = 40,
  labelW = 0
): View {
  if (!points.length) return { x: 0, y: 0, k: 1 }
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const w = Math.max(1, x1 - x0)
  const h = Math.max(1, y1 - y0)
  // Fitting may go below the wheel's smallest zoom: every dot must be on screen.
  const k = Math.max(
    0.01,
    Math.min(FIT_MAX_K, (size.w - 2 * pad - labelW) / w, (size.h - 2 * pad) / h)
  )
  return {
    k,
    x: size.w / 2 - ((x0 + x1) / 2) * k - labelW / 2,
    y: size.h / 2 - ((y0 + y1) / 2) * k
  }
}

/** A label the graph would like to show, in screen pixels; `w` is its estimated width. */
export interface LabelCandidate {
  id: number
  x: number
  y: number
  w: number
  /** Height of the label's box; one line's worth when left out. */
  h?: number
  priority: number
  /** The ideas he is looking at (selected, its neighbours, search hits) may cross dots. */
  force?: boolean
}

const LABEL_GAP = 11
const LABEL_H = 18

/**
 * Which labels to show and on which side of their dot: the most important first, each to the
 * right if that space is free and on screen, else to the left, else not at all. So labels
 * never overlap each other, cover other dots or run off the edge, however dense the graph is.
 */
export function placeLabels(
  candidates: LabelCandidate[],
  size: { w: number; h: number },
  dots: Array<{ x: number; y: number }> = [],
  /** Areas labels must stay out of, such as the legend and the zoom buttons. */
  reserved: Array<[number, number, number, number]> = []
): Map<number, 'right' | 'left'> {
  const placed = new Map<number, 'right' | 'left'>()
  const R = 7
  type Box = [number, number, number, number]
  const apart = (b: Box, o: Box): boolean =>
    b[2] <= o[0] || b[0] >= o[2] || b[3] <= o[1] || b[1] >= o[3]
  // Dots are obstacles for optional labels; a label starts beyond its own dot, so it never counts.
  const dotBoxes: Box[] = dots.map((d) => [d.x - R, d.y - R, d.x + R, d.y + R])
  const boxes: Box[] = [...reserved]
  const free = (b: Box, force: boolean): boolean =>
    b[0] >= 0 &&
    b[2] <= size.w &&
    b[1] >= 0 &&
    b[3] <= size.h &&
    boxes.every((o) => apart(b, o)) &&
    (force || dotBoxes.every((o) => apart(b, o)))
  const order = [...candidates].sort((a, b) => b.priority - a.priority || a.id - b.id)
  for (const c of order) {
    const h = c.h ?? LABEL_H
    const top = c.y - h / 2 - 1
    const right: [number, number, number, number] = [
      c.x + LABEL_GAP,
      top,
      c.x + LABEL_GAP + c.w,
      top + h
    ]
    const left: [number, number, number, number] = [
      c.x - LABEL_GAP - c.w,
      top,
      c.x - LABEL_GAP,
      top + h
    ]
    const force = c.force ?? false
    if (free(right, force)) {
      boxes.push(right)
      placed.set(c.id, 'right')
    } else if (free(left, force)) {
      boxes.push(left)
      placed.set(c.id, 'left')
    }
  }
  return placed
}

/**
 * Breaks a name into lines of about `maxChars`: at spaces, and inside a word longer than a line.
 * At most `maxLines` lines; when the name needs more, the last line takes the rest (and may run
 * longer). Never an ellipsis: the whole name is always there.
 */
export function wrapLabel(text: string, maxChars: number, maxLines = 3): string[] {
  const width = Math.max(1, Math.floor(maxChars))
  // Pieces of the text; `glued` pieces continue a word cut in the middle, with no space before.
  const pieces: Array<{ s: string; glued: boolean }> = []
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    for (let i = 0; i < word.length; i += width)
      pieces.push({ s: word.slice(i, i + width), glued: i > 0 })
  }
  const lines: Array<Array<{ s: string; glued: boolean }>> = []
  const lenOf = (l: Array<{ s: string; glued: boolean }>): number =>
    l.reduce((n, p, i) => n + p.s.length + (i > 0 && !p.glued ? 1 : 0), 0)
  for (const p of pieces) {
    const last = lines[lines.length - 1]
    const extra = p.glued ? p.s.length : p.s.length + 1
    if (last && !p.glued && lenOf(last) + extra <= width) last.push(p)
    else lines.push([p])
  }
  const join = (l: Array<{ s: string; glued: boolean }>): string =>
    l.reduce((acc, p, i) => acc + (i > 0 && !p.glued ? ' ' : '') + p.s, '')
  if (lines.length <= maxLines) return lines.map(join)
  const head = lines.slice(0, maxLines - 1).map(join)
  const rest = lines.slice(maxLines - 1).flat()
  return [...head, join(rest.map((p, i) => (i === 0 ? { ...p, glued: false } : p)))]
}

/**
 * How strongly idea names and area names show at zoom `k`: idea names from `until` x 1.25 and up,
 * area names from `until` x 0.8 and down, one trading places with the other in between.
 */
export function labelFade(k: number, until: number): { ideas: number; areas: number } {
  const lo = until * 0.8
  const hi = until * 1.25
  const ideas = Math.min(1, Math.max(0, (k - lo) / (hi - lo)))
  return { ideas, areas: 1 - ideas }
}

/**
 * The zoom idea names give way to area names at. The untouched default means "names show where
 * the graph opens" (fully, at the fit zoom); any value he set is used as it is.
 */
export function labelsUntilFor(setting: number, fitK: number): number {
  return setting === DEFAULT_VIEW.labelsUntil ? Math.min(setting, fitK / 1.25) : setting
}

const SYMBOLS: Record<string, string> = {
  mid: '|',
  cap: '∩',
  cup: '∪',
  cdot: '·',
  times: '×',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  to: '→',
  infty: '∞',
  pi: 'π',
  theta: 'θ',
  alpha: 'α',
  beta: 'β',
  lambda: 'λ',
  mu: 'μ',
  sigma: 'σ',
  Delta: 'Δ',
  sqrt: '√',
  pm: '±',
  approx: '≈',
  int: '∫',
  sum: 'Σ',
  in: '∈',
  lim: 'lim',
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  ln: 'ln',
  log: 'log'
}

const BRACKETS: Record<string, [string, string]> = {
  pmatrix: ['(', ')'],
  bmatrix: ['[', ']'],
  vmatrix: ['|', '|']
}

/** An idea's text as a plain one-line label: LaTeX becomes readable symbols ("P(A|B)"). */
export function labelText(t: string): string {
  return (
    t
      .replace(/\$/g, '')
      // A vector or matrix becomes a bracketed list: (3, -4, 12), or [1, 2; 3, 4] row by row.
      .replace(
        /\\begin\{([pbvB]?matrix)\}([\s\S]*?)\\end\{\1\}/g,
        (_, env: string, body: string) => {
          const rows = body
            .split(/\\\\/)
            .map((r) =>
              r
                .split('&')
                .map((c) => c.trim())
                .filter(Boolean)
            )
            .filter((r) => r.length)
          const column = rows.every((r) => r.length === 1)
          const inner = column ? rows.flat().join(', ') : rows.map((r) => r.join(', ')).join('; ')
          const [open, close] = BRACKETS[env] ?? ['(', ')']
          return `${open}${inner}${close}`
        }
      )
      // Other environments (aligned, cases…) keep their content; line breaks become spaces.
      .replace(/\\(begin|end)\{[^{}]*\}/g, '')
      .replace(/\\\\/g, ' ')
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
      // Symbols become characters; formatting commands (\vec, \mathbf…) vanish, leaving their
      // argument once the braces go.
      .replace(/\\([a-zA-Z]+) ?/g, (_, name: string) => SYMBOLS[name] ?? '')
      .replace(/[{}]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/** The dot an arrow key should move to: the nearest one that way, preferring dots in line with
 * the current one (sideways distance counts double). Null when there is none that way. */
export function nearestInDirection(
  from: { x: number; y: number },
  points: Array<{ id: number; x: number; y: number }>,
  dir: 'left' | 'right' | 'up' | 'down'
): number | null {
  let best: number | null = null
  let bestScore = Infinity
  for (const p of points) {
    const dx = p.x - from.x
    const dy = p.y - from.y
    const ahead = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy
    const aside = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx)
    if (ahead <= 0) continue
    const score = ahead + 2 * aside
    if (score < bestScore) {
      bestScore = score
      best = p.id
    }
  }
  return best
}

/**
 * What a dot is called on the map: its name (graph conciseness 2026-12-03), else its statement
 * as plain text, cut at 42 characters.
 */
export function ideaLabel(i: { name?: string | null; text: string }): string {
  if (i.name?.trim()) return i.name.trim()
  const p = labelText(i.text)
  return p.length > 42 ? `${p.slice(0, 41).trimEnd()}…` : p
}

/** How a dot is read aloud: "name: statement", or the statement alone when it has no name. */
export function ideaSpoken(i: { name?: string | null; text: string }): string {
  const text = labelText(i.text)
  return i.name?.trim() ? `${i.name.trim()}: ${text}` : text
}
