import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import { useTranslation } from 'react-i18next'
import type { GraphMapData } from '../../../shared/ipc'
import { layoutGraph, settleFrames, type Physics } from './forceLayout'
import {
  DEFAULT_VIEW,
  layoutPhysics,
  type GraphViewSettings
} from '../../../core/graph/view-settings'
import { OTHER, lessonColour, subjectAnchors } from '../../../core/graph/subjects'
import type { MapSubject } from '../../../core/graph/types'
import {
  fitView,
  ideaLabel,
  ideaSpoken,
  labelFade,
  labelsUntilFor,
  nearestInDirection,
  placeLabels,
  wrapLabel,
  zoomAt,
  type View
} from './viewport'
import './graph.css'
import { SandBackdrop } from './SandBackdrop'
import type { Anchor } from '../sand/field'
import { glowFreshness, ideaLook, ideaStrength, type IdeaLook } from '../../../core/graph/freshness'
import { kinLinks } from '../../../core/graph/kin'
import { localDate } from '../../../core/common/dates'

/** Ideas new since he last looked land one after another, this far apart (ms). */
const SPLASH_GAP = 150
/** Ripples kept for the sand; older ones have long since run out. */
const KEEP_RIPPLES = 8

const DOT_R = 6
/** A known idea's glass bead is this much larger than a plain dot. */
const BEAD = 1.25
/** A learned idea's thin ring sits this far (px) outside its dot. */
const RING_GAP = 2.5
/** A fading idea keeps a small core inside its dotted ring: this share of the dot. */
const CORE = 0.42
/** Links stop this far (px) short of a dot, clear of its ring. */
const LINK_GAP = 4
/** How far (px) the pointer must move before a press becomes a drag. */
const DRAG_START = 4
/** Before the box is measured (and in tests), assume a typical size. */
const DEFAULT_SIZE = { w: 840, h: 520 }
const PHYSICS_KEYS: Array<keyof Physics> = [
  'repulsion',
  'linkPull',
  'linkLength',
  'centrePull',
  'groupPull',
  'friction'
]

type Pt = { x: number; y: number }

const prefersReducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

type DotState = 'selected' | 'hovered' | 'near' | 'hit' | 'faded' | 'plain'

/**
 * The groups the field is coloured by: areas when the graph has them (knowledge graph design
 * 2026-12-02), subjects in older data, or every idea in one plain group.
 */
/**
 * An idea's pebble in its topic's colour (new look, batch 6): a glass bead for known well, a dot
 * in a thin ring for learned, a dotted ring round a small core for fading, and a hollow ring of
 * dashes for an idea still to learn. Drawn round (0, 0); graph.css gives each shape its look.
 */
function Pebble(props: {
  look: IdeaLook | 'next'
  /** A plain dot's radius: the bead is a little larger, the ring sits a little outside. */
  r: number
  /** What the dot was before the looks: tests and the tour read it. */
  status: 'solid' | 'dim' | 'next'
  colour?: string
}): JSX.Element {
  const { look, r } = props
  const dot = look === 'known' ? r * BEAD : r
  return (
    <g
      className="graph-pebble"
      data-look={look}
      style={props.colour ? ({ '--dot': props.colour } as CSSProperties) : undefined}
    >
      <circle r={dot} className="graph-dot" data-status={props.status} />
      {look === 'known' && (
        <>
          <circle r={dot} className="graph-bead-shade" fill="url(#graph-bead-shade)" />
          <circle r={dot * 0.2} cx={-dot * 0.32} cy={-dot * 0.36} className="graph-bead-glint" />
        </>
      )}
      {look === 'learned' && <circle r={r + RING_GAP} className="graph-ring" />}
      {look === 'fading' && <circle r={r * CORE} className="graph-core" />}
    </g>
  )
}

/** One look in the key, drawn exactly as on the map, in grey. */
function KeyDot({ look }: { look: IdeaLook | 'next' }): JSX.Element {
  const status = look === 'fading' ? 'dim' : look === 'next' ? 'next' : 'solid'
  return (
    <svg className="graph-key-dot" viewBox="-10 -10 20 20" aria-hidden="true">
      <Pebble look={look} r={DOT_R} status={status} />
    </svg>
  )
}

function subjectsOf(data: GraphMapData, otherName: string, byLesson = false): MapSubject[] {
  if (byLesson) {
    const drawn = new Set(data.ideas.map((i) => i.group))
    return data.groups
      .filter((g) => drawn.has(g.key))
      .map((g) => ({ id: g.key, name: g.label, colour: lessonColour(g.key), count: g.count }))
  }
  if (data.areas?.length) return data.areas
  if (data.subjects?.length) return data.subjects
  return data.ideas.length
    ? [{ id: OTHER, name: otherName, colour: '', count: data.ideas.length }]
    : []
}

/** A suggested next idea's id in the layout: negative, so it never meets an idea's id. */
const nextKey = (id: number): number => -id

/**
 * His whole graph, drawn as one field (final-version design §7): each subject a soft glow of its
 * colour with its name, a dot per idea in its subject's colour, a faint arrow from each premise to
 * the idea it leads to. Laid out once (seeded, so it never jumps), then panned by dragging and
 * zoomed with the wheel or a trackpad pinch. Selecting an idea lights its neighbours and fades the
 * rest; search hits stand out the same way. Every dot is a focusable button.
 */
export function GraphMap({
  data,
  selected,
  highlight,
  onSelect,
  onClear,
  onSelectNext,
  onRenameArea,
  view = DEFAULT_VIEW,
  pinsResetKey,
  keepPins = true,
  hidden = false
}: {
  data: GraphMapData
  selected: number | null
  highlight: Set<number>
  onSelect: (id: number) => void
  /** A click on empty space (not a drag): closes the open idea. */
  onClear?: () => void
  /** Opens a suggested next idea's card. */
  onSelectNext?: (id: number) => void
  /** Renames an area (its id as drawn); offered on the area names when areas are drawn. */
  onRenameArea?: (id: string, name: string) => void
  /** How the map looks (sizes, label hand-over); the original look when left out. */
  view?: GraphViewSettings
  /** When this changes, his dragged-in places are let go and the map settles again. */
  pinsResetKey?: number
  /** Whether dragged-in places are loaded and saved (the tour's example keeps none). */
  keepPins?: boolean
  /** Kept mounted but out of sight (another tab is shown): settles jump to their end. */
  hidden?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const dotR = DOT_R * view.nodeSize
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(DEFAULT_SIZE)
  const legendRef = useRef<HTMLUListElement>(null)
  /** Where the legend sits, so labels keep out from under it. */
  const [reserved, setReserved] = useState<Array<[number, number, number, number]>>([])
  /** His own pan and zoom, kept until the search hits change (not on resize or new ideas). */
  const [manual, setManual] = useState<{ key: string; view: View } | null>(null)
  const drag = useRef<{
    x: number
    y: number
    view: View
    moved: boolean
    /** Set when the press began on a dot: the drag then moves that dot instead of panning. */
    dot?: { id: number; from: Pt; last?: Pt }
  } | null>(null)
  /** Where he dragged dots to; held in place while everything else settles round them. */
  const [pins, setPins] = useState(new Map<number, Pt>())
  const frameRef = useRef<number | null>(null)
  /** The settle being animated, so hiding the map can jump it to its end. */
  const settling = useRef<{
    frames: Array<Map<number, Pt>>
    show: (f: Map<number, Pt>) => void
  } | null>(null)
  /** Bumped whenever the frames stop, so a frame already asked for does nothing. */
  const settleRun = useRef(0)
  const hiddenRef = useRef(hidden)
  /** The map is not laid out or drawn until his saved pins have answered (one layout, no flicker). */
  const [pinsReady, setPinsReady] = useState(() => !keepPins || !window.lc)
  /** Set when a press ended a drag, so the click that follows doesn't open a dot. */
  const dragged = useRef(false)
  /** The one dot that is a tab stop; arrow keys move it (and focus) between dots. */
  const [focusId, setFocusId] = useState<number | null>(null)
  /** The area name being edited, where its box sits on screen. */
  const [renaming, setRenaming] = useState<{
    id: string
    name: string
    x: number
    y: number
  } | null>(null)
  /** The idea under the pointer: lit like a selection while nothing is selected. */
  const [hovered, setHovered] = useState<number | null>(null)
  /** Rings sent through the sand (a dot under the pointer, a new idea landing). */
  const [ripples, setRipples] = useState<Array<{ x: number; y: number; id: number }>>([])
  const rippleId = useRef(0)
  const splashed = useRef(false)

  const ids = new Set(data.ideas.map((i) => i.id))
  const links = data.links.filter((l) => ids.has(l.source) && ids.has(l.target))
  /** Chains whose ideas are all still drawn; the rest are left out, never drawn to nowhere. */
  const chains = (data.chains ?? [])
    .map((c) => ({ ...c, premises: [...new Set(c.premises.filter((p) => ids.has(p)))] }))
    .filter((c) => ids.has(c.conclusion) && c.premises.length >= 2)
  /** Plain links a chain's meeting point already draws. */
  const covered = new Set(chains.flatMap((c) => c.premises.map((p) => `${p}>${c.conclusion}`)))
  const byLesson = view.groupBy === 'lesson'
  const subjects = subjectsOf(data, t('graph.map.other'), byLesson)
  const byArea = !byLesson && !!data.areas?.length
  const subjectOf = (idea: {
    subjectId?: string | null
    areaId?: string
    group?: string
  }): string => (byLesson ? idea.group : byArea ? idea.areaId : idea.subjectId) ?? OTHER
  // Suggested next ideas sit in their area too, tied to what they build on.
  const nexts = (data.next ?? []).map((n) => ({
    ...n,
    key: nextKey(n.id),
    group: byLesson ? '\u0000none' : n.areaId === null ? OTHER : String(n.areaId),
    after: n.after.filter((a) => ids.has(a))
  }))
  const nextLinks = nexts.flatMap((n) => n.after.map((a) => ({ source: a, target: n.key })))
  const key = `${data.ideas.map((i) => `${i.id}:${subjectOf(i)}`).join(',')}|${links.map((l) => `${l.source}-${l.target}`).join(',')}|${nexts.map((n) => `${n.key}:${n.after.join('.')}`).join(',')}`
  const world = Math.max(600, Math.round(90 * Math.sqrt(data.ideas.length)))
  /** The layout, redone when the ideas or links change; ideas already drawn keep their places. */
  const [layout, setLayout] = useState<{
    key: string
    world: number
    at: Map<number, { x: number; y: number }>
  } | null>(null)
  /** Each group's place: where its ideas already are, or a ring place for a new group. */
  const anchorsFrom = (before?: Map<number, Pt>): Map<number, Pt> | undefined => {
    const places = subjectAnchors(subjects, world)
    // A subject already on screen keeps its place: its anchor is where its ideas already are, so
    // ideas arriving while the graph is open join it. Only new subjects take a ring place.
    if (before?.size)
      for (const sub of subjects) {
        const pts = data.ideas
          .filter((i) => subjectOf(i) === sub.id)
          .map((i) => before.get(i.id))
          .filter((p): p is Pt => !!p)
        if (pts.length)
          places.set(sub.id, {
            x: pts.reduce((n, p) => n + p.x, 0) / pts.length,
            y: pts.reduce((n, p) => n + p.y, 0) / pts.length
          })
      }
    const anchors = new Map([
      ...data.ideas.flatMap((i) => {
        const a = places.get(subjectOf(i))
        return a ? [[i.id, a] as const] : []
      }),
      ...nexts.flatMap((n) => {
        const a = places.get(n.group)
        return a ? [[n.key, a] as const] : []
      })
    ])
    return subjects.length > 1 ? anchors : undefined
  }
  const physics: Physics = layoutPhysics(view)
  const nodes = [...data.ideas, ...nexts.map((n) => ({ id: n.key }))]
  const allLinks = [...links, ...nextLinks]
  // Ideas sharing a tag or a lesson are drawn a little closer (2026-12-06), by links never drawn.
  const kin = kinLinks(data.ideas)
  /** His pins for ideas that are drawn; any other id is ignored. */
  const livePins = (all: Map<number, Pt>): Map<number, Pt> =>
    new Map([...all].filter(([id]) => ids.has(id)))
  let at = layout?.at
  if (!pinsReady) at = new Map()
  else if (!at || layout?.key !== key || layout.world !== world) {
    at = layoutGraph(nodes, allLinks, { w: world, h: world }, 300, {
      clamp: false,
      previous: layout?.at,
      anchors: anchorsFrom(layout?.at),
      physics,
      pins: livePins(pins),
      kin
    })
    setLayout({ key, world, at })
  }
  const colourOf = new Map(subjects.map((s) => [s.id, s.colour || 'var(--muted)']))

  // Watch the box's size so the view fits the screen it is on.
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height })
      setReserved(
        [legendRef.current].flatMap((x) => {
          if (!x) return []
          const b = x.getBoundingClientRect()
          return [[b.left - r.left, b.top - r.top, b.right - r.left, b.bottom - r.top]] as Array<
            [number, number, number, number]
          >
        })
      )
    })
    ro.observe(el)
    if (legendRef.current) ro.observe(legendRef.current)
    return () => ro.disconnect()
  }, [])

  // The view fits the search hits when there are some, otherwise everything, and fits again
  // whenever they, the graph or the box change; panning and zooming override it until then.
  const hitKey = [...highlight].sort((a, b) => a - b).join(',')
  const fitKey = `${hitKey}|${key}|${size.w}x${size.h}|${pinsReady}`
  const fitted = useMemo(() => {
    const hits = [...highlight].filter((id) => at.has(id))
    const fit = hits.length ? hits.map((id) => [id, at.get(id)!] as const) : [...at.entries()]
    // The label beside the rightmost dot takes room too, so the drawing as seen sits centred.
    const right = fit.reduce<(typeof fit)[number] | null>(
      (b, e) => (!b || e[1].x > b[1].x ? e : b),
      null
    )
    const idea = right && data.ideas.find((i) => i.id === right[0])
    const labelW = idea
      ? Math.max(1, ...wrapLabel(ideaLabel(idea), 18).map((l) => l.length)) * 6.6 * view.labelSize
      : 0
    return fitView(
      fit.map((e) => e[1]),
      size,
      64,
      labelW
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey])
  const v = manual?.key === hitKey ? manual.view : fitted
  const fade = labelFade(v.k, labelsUntilFor(view.labelsUntil, fitted.k))
  const setView = (next: View): void => setManual({ key: hitKey, view: next })
  const live = useRef({ v, hitKey })
  useEffect(() => {
    live.current = { v, hitKey }
  })

  // Everything a settle needs from the latest render.
  const settleCtx = useRef({ at, key, nodes, allLinks, kin, anchorsFrom, physics, livePins, pins })
  useEffect(() => {
    settleCtx.current = { at, key, nodes, allLinks, kin, anchorsFrom, physics, livePins, pins }
  })
  const stopFrames = (): void => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    settling.current = null
    settleRun.current += 1
  }
  /**
   * Settles the layout from where the dots are now, one frame per animation frame. With
   * `regroup`, each group is drawn to its ring place for the grouping now chosen, not to where
   * its ideas happen to be.
   */
  const settle = (pinsNow?: Map<number, Pt>, regroup = false): void => {
    stopFrames()
    const c = settleCtx.current
    const frames = settleFrames(c.nodes, c.allLinks, c.at, c.physics, {
      anchors: c.anchorsFrom(regroup ? undefined : c.at),
      pins: c.livePins(pinsNow ?? c.pins),
      kin: c.kin
    })
    const show = (frame: Map<number, Pt>): void =>
      setLayout((l) => (l && l.key === c.key ? { ...l, at: frame } : l))
    // Out of sight, or with reduced motion, the settle jumps to its end.
    if (prefersReducedMotion() || hiddenRef.current || frames.length < 2) {
      show(frames[frames.length - 1])
      return
    }
    let i = 0
    const run = settleRun.current
    settling.current = { frames, show }
    const step = (): void => {
      if (run !== settleRun.current) return
      frameRef.current = null
      i += 1
      show(frames[i])
      if (i < frames.length - 1) frameRef.current = requestAnimationFrame(step)
      else settling.current = null
    }
    frameRef.current = requestAnimationFrame(step)
  }
  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    },
    []
  )
  // Hidden mid-settle: no more frames; the dots go straight to where the settle ends.
  useEffect(() => {
    hiddenRef.current = hidden
    if (!hidden || !settling.current) return
    const { frames, show } = settling.current
    stopFrames()
    show(frames[frames.length - 1])
  }, [hidden])

  // His dragged-in places load once, before anything is laid out, so the map is laid out once
  // round them. If they cannot be read, it is laid out without.
  useEffect(() => {
    if (!keepPins) return
    let alive = true
    Promise.resolve(window.lc?.invoke('graph:pins-get', undefined))
      .then((res) => {
        const loaded = new Map<number, Pt>()
        for (const [k, p] of Object.entries(res ?? {})) {
          const id = Number(k)
          if (Number.isInteger(id) && Number.isFinite(p?.x) && Number.isFinite(p?.y))
            loaded.set(id, { x: p.x, y: p.y })
        }
        return loaded
      })
      .catch(() => new Map<number, Pt>())
      .then((loaded) => {
        if (!alive) return
        stopFrames()
        if (loaded.size) setPins(loaded)
        setPinsReady(true)
      })
    return () => {
      alive = false
    }
  }, [keepPins])

  // Reset to defaults lets go of the pins; any physics change settles from where the dots are,
  // and so does a new grouping, towards the new groups' places.
  const physicsKey = PHYSICS_KEYS.map((k) => physics[k]).join(',')
  const lastPhysics = useRef(physicsKey)
  const lastGroupBy = useRef(view.groupBy)
  const lastReset = useRef(pinsResetKey)
  useEffect(() => {
    if (lastReset.current === pinsResetKey) return
    lastReset.current = pinsResetKey
    // This render's physics or grouping change (a reset can change both) is settled here, once
    // and without pins.
    const regroup = lastGroupBy.current !== view.groupBy
    lastPhysics.current = physicsKey
    lastGroupBy.current = view.groupBy
    setPins(new Map())
    settle(new Map(), regroup)
    // settle reads the latest render through settleCtx.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinsResetKey])
  useEffect(() => {
    const regroup = lastGroupBy.current !== view.groupBy
    if (lastPhysics.current === physicsKey && !regroup) return
    lastPhysics.current = physicsKey
    lastGroupBy.current = view.groupBy
    settle(undefined, regroup)
    // Only a changed physics value or grouping settles; settle reads the latest render through
    // settleCtx.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [physicsKey, view.groupBy])
  /** A dragged dot is let go: its place is kept, and the rest settle round it. */
  const dropDot = (id: number, to: Pt): void => {
    const next = new Map(settleCtx.current.pins).set(id, to)
    setPins(next)
    if (keepPins)
      void Promise.resolve(window.lc?.invoke('graph:pins-set', { id, x: to.x, y: to.y })).catch(
        (e: unknown) => {
          console.warn('Could not save the dot’s place', e)
        }
      )
    settle(next)
  }

  // The wheel zooms at the pointer; it needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))
      const point = { x: e.clientX - r.left, y: e.clientY - r.top }
      setManual((m) => {
        const { v: shown, hitKey: k } = live.current
        const base = m && m.key === k ? m.view : shown
        return { key: k, view: zoomAt(base, factor, point) }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // A selection wins over the pointer; without one, the idea under the pointer lights the same way.
  const lit = selected ?? (hovered !== null && ids.has(hovered) ? hovered : null)
  const near = new Set<number>()
  if (lit !== null)
    for (const l of links) {
      if (l.source === lit) near.add(l.target)
      if (l.target === lit) near.add(l.source)
    }
  const stateOf = (id: number): DotState =>
    id === selected
      ? 'selected'
      : id === lit
        ? 'hovered'
        : near.has(id)
          ? 'near'
          : highlight.has(id)
            ? 'hit'
            : lit !== null || highlight.size
              ? 'faded'
              : 'plain'

  const toScreen = (p: { x: number; y: number }): { x: number; y: number } => ({
    x: p.x * v.k + v.x,
    y: p.y * v.k + v.y
  })
  const ARROWS: Record<string, 'left' | 'right' | 'up' | 'down'> = {
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'up',
    ArrowDown: 'down'
  }
  const tabStop =
    focusId !== null && ids.has(focusId)
      ? focusId
      : selected !== null && ids.has(selected)
        ? selected
        : (data.ideas[0]?.id ?? null)
  /** Moves focus to another dot, panning so it is on screen. */
  const moveFocus = (from: number, dir: 'left' | 'right' | 'up' | 'down'): void => {
    const here = at.get(from)
    if (!here) return
    const next = nearestInDirection(
      here,
      [...at.entries()].filter(([id]) => id !== from).map(([id, p]) => ({ id, ...p })),
      dir
    )
    if (next === null) return
    setFocusId(next)
    const p = toScreen(at.get(next)!)
    const margin = 40
    if (p.x < margin || p.x > size.w - margin || p.y < margin || p.y > size.h - margin) {
      const w = at.get(next)!
      setView({ ...v, x: size.w / 2 - w.x * v.k, y: size.h / 2 - w.y * v.k })
    }
    box.current?.querySelector<SVGGElement>(`[data-idea="${next}"]`)?.focus()
  }
  const degree = new Map<number, number>()
  for (const l of links)
    for (const id of [l.source, l.target]) degree.set(id, (degree.get(id) ?? 0) + 1)
  // Every idea would like a label: the ones he is looking at first, then the most linked.
  // placeLabels keeps those that fit, so zooming in reveals more of them.
  const labelLines = (idea: { name?: string | null; text: string }): string[] =>
    wrapLabel(ideaLabel(idea), 18)
  const RANK: Record<DotState, number> = {
    selected: 1000,
    hovered: 900,
    near: 500,
    hit: 400,
    plain: 0,
    faded: 0
  }
  // Each subject's glow sits on its ideas: centred on them, as wide as they spread, and as bright
  // as the last day any of them was learned or reviewed (living graph design 2026-12-04).
  const today = localDate()
  const glows = subjects.flatMap((sub) => {
    const members = data.ideas.filter((i) => subjectOf(i) === sub.id)
    const lastActive = members.reduce<string | null>(
      (m, i) => (i.active && (!m || i.active > m) ? i.active : m),
      null
    )
    const fresh = Math.round(glowFreshness(lastActive, today) * 100) / 100
    const pts = members
      .map((i) => at.get(i.id))
      .filter((p): p is { x: number; y: number } => !!p)
      .map(toScreen)
    if (!pts.length) return []
    const cx = pts.reduce((n, p) => n + p.x, 0) / pts.length
    const cy = pts.reduce((n, p) => n + p.y, 0) / pts.length
    const spread = Math.max(...pts.map((p) => Math.hypot(p.x - cx, p.y - cy)))
    const top = Math.min(...pts.map((p) => p.y))
    const bottom = Math.max(...pts.map((p) => p.y))
    return [
      {
        sub,
        cx,
        cy,
        r: Math.max(60, spread * 1.3 + 40) * view.spread,
        top,
        bottom,
        nameY: top - 16,
        fresh
      }
    ]
  })

  // The sand, in the map's own coordinates: rings round strong ideas, looser rings round the
  // rest, thinner patches round fading ones, spread over all of them.
  const sandAnchors: Anchor[] = data.ideas.flatMap((idea) => {
    const w = at.get(idea.id)
    if (!w) return []
    const kind = ideaStrength(idea, today)
    return [
      {
        x: w.x,
        y: w.y,
        kind: kind === 'strong' ? 'gather' : kind === 'fading' ? 'erode' : 'settle'
      } as Anchor
    ]
  })
  const worldPts = [...at.values()]
  const extent = worldPts.length
    ? {
        x0: Math.min(...worldPts.map((p) => p.x)),
        y0: Math.min(...worldPts.map((p) => p.y)),
        x1: Math.max(...worldPts.map((p) => p.x)),
        y1: Math.max(...worldPts.map((p) => p.y))
      }
    : null
  const rippleAt = (id: number): void => {
    const w = at.get(id)
    if (!w) return
    rippleId.current += 1
    const next = { x: w.x, y: w.y, id: rippleId.current }
    setRipples((all) => [...all.slice(-(KEEP_RIPPLES - 1)), next])
  }

  // Ideas learned since he last opened the graph land with a small splash, once, one after another.
  const freshIds = data.ideas
    .filter((i) => i.fresh)
    .slice(0, 12)
    .map((i) => i.id)
    .join(',')
  // The first new ideas seen are kept: a map reloaded part-way through (after the visit was marked
  // seen, so nothing is new any more) lets the splash finish instead of cutting it short.
  const [splashIds, setSplashIds] = useState('')
  if (!splashIds && freshIds) setSplashIds(freshIds)
  useEffect(() => {
    if (splashed.current || !splashIds) return
    const ids = splashIds.split(',').map(Number)
    const timers = ids.map((id, n) =>
      window.setTimeout(
        () => {
          rippleAt(id)
          if (n === ids.length - 1) splashed.current = true
        },
        300 + n * SPLASH_GAP
      )
    )
    return () => timers.forEach(clearTimeout)
    // rippleAt reads the layout, which is settled by the time a timer fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splashIds])
  // Each name sits just above its cluster's highest dot, so it never covers an idea; when that
  // spot is taken by a bigger subject's name, it tries below the cluster, then further out.
  const nameBox = (g: (typeof glows)[number], y: number): [number, number, number, number] => {
    const half = (g.sub.name.length * 8.6 * view.areaNameSize) / 2
    return [g.cx - half, y - 16, g.cx + half, y + 6]
  }
  const clear = (b: number[], o: number[]): boolean =>
    b[2] <= o[0] || b[0] >= o[2] || b[3] <= o[1] || b[1] >= o[3]
  const nameBoxes: Array<[number, number, number, number]> = []
  for (const g of glows) {
    const spots = [g.top - 16, g.bottom + 26]
    for (let k = 1; k <= 8; k++) spots.push(g.top - 16 - 22 * k, g.bottom + 26 + 22 * k)
    const y = spots.find((at) => nameBoxes.every((o) => clear(nameBox(g, at), o))) ?? spots[0]
    g.nameY = y
    nameBoxes.push(nameBox(g, y))
  }
  const sides = placeLabels(
    data.ideas.flatMap((idea) => {
      const w = at.get(idea.id)
      if (!w) return []
      const state = stateOf(idea.id)
      const n = degree.get(idea.id) ?? 0
      const p = toScreen(w)
      const lines = labelLines(idea)
      return [
        {
          id: idea.id,
          x: p.x,
          y: p.y,
          w: Math.max(1, ...lines.map((l) => l.length)) * 6.6 * view.labelSize,
          h: lines.length * 13 * view.labelSize,
          priority: RANK[state] + n,
          // The ones he is looking at may cross dots; the rest keep clear of them.
          force: RANK[state] > 0
        }
      ]
    }),
    size,
    [...at.values()].map(toScreen),
    // Area names only take room while they can be seen.
    [...reserved, ...(view.areaNames && fade.areas > 0 ? nameBoxes : [])]
  )

  return (
    <div className="graph-map">
      <div
        ref={box}
        className="graph-map-canvas"
        onPointerDown={(e) => {
          // The buttons and key are not part of the graph: a press there is just a click.
          if ((e.target as Element).closest('button, .graph-key, .area-rename')) return
          const el = (e.target as Element).closest('[data-idea]')
          const id = el ? Number(el.getAttribute('data-idea')) : null
          const from = id === null ? undefined : at.get(id)
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            view: v,
            moved: false,
            dot: id !== null && from ? { id, from } : undefined
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const dx = e.clientX - d.x
          const dy = e.clientY - d.y
          // Only a real move becomes a drag, so a click on a dot still opens it.
          if (!d.moved) {
            if (Math.hypot(dx, dy) < DRAG_START) return
            d.moved = true
            ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
          }
          if (d.dot) {
            // The dot follows the pointer; the rest wait until it is let go.
            stopFrames()
            const id = d.dot.id
            const to = { x: d.dot.from.x + dx / d.view.k, y: d.dot.from.y + dy / d.view.k }
            d.dot.last = to
            setLayout((l) => (l ? { ...l, at: new Map(l.at).set(id, to) } : l))
            return
          }
          setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy })
        }}
        onPointerUp={() => {
          const d = drag.current
          dragged.current = d?.moved ?? false
          drag.current = null
          if (d?.moved && d.dot?.last) dropDot(d.dot.id, d.dot.last)
        }}
        onPointerCancel={() => {
          const d = drag.current
          drag.current = null
          if (d?.moved && d.dot?.last) dropDot(d.dot.id, d.dot.last)
        }}
      >
        <SandBackdrop view={v} extent={extent} anchors={sandAnchors} ripples={ripples} />
        <svg
          width="100%"
          height="100%"
          aria-label={t('graph.map.graph_label')}
          onClick={(e) => {
            if ((e.target as Element).closest('[role="button"], button, .graph-key')) return
            if (dragged.current) {
              dragged.current = false
              return
            }
            onClear?.()
          }}
        >
          <defs>
            <marker
              id="graph-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth={7 * view.arrowSize}
              markerHeight={7 * view.arrowSize}
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" className="graph-arrow-head" />
            </marker>
            {(view.regions ? glows : []).map((g, i) => (
              <radialGradient key={g.sub.id} id={`graph-glow-${i}`} data-freshness={g.fresh}>
                <stop
                  offset="0"
                  style={{
                    stopColor: colourOf.get(g.sub.id),
                    stopOpacity: `calc(var(--glow-strength) * ${Math.round(view.strength * g.fresh * 100) / 100})`
                  }}
                />
                <stop
                  offset={Math.min(0.9, Math.max(0.2, 0.55 / view.softness))}
                  style={{
                    stopColor: colourOf.get(g.sub.id),
                    stopOpacity: `calc(var(--glow-strength) * ${Math.round(view.strength * g.fresh * 40) / 100})`
                  }}
                />
                <stop offset="1" style={{ stopColor: colourOf.get(g.sub.id), stopOpacity: 0 }} />
              </radialGradient>
            ))}
            {/* A glass bead's shading, the same over any colour: clear at the upper left where
                the light falls, darker round the lower rim. */}
            <radialGradient id="graph-bead-shade" cx="0.38" cy="0.32" r="0.75">
              <stop offset="0" className="graph-bead-lit" />
              <stop offset="0.55" className="graph-bead-mid" />
              <stop offset="1" className="graph-bead-rim" />
            </radialGradient>
          </defs>
          <g className="graph-glows" data-dim={lit !== null || highlight.size > 0 || undefined}>
            {(view.regions ? glows : []).map((g, i) => (
              <circle
                key={g.sub.id}
                className="graph-glow"
                data-subject={g.sub.id}
                cx={g.cx}
                cy={g.cy}
                r={g.r}
                fill={`url(#graph-glow-${i})`}
              />
            ))}
            {(view.areaNames ? glows : []).map((g) => {
              // A name faded right out is not there for the keyboard or a screen reader either.
              const seen = fade.areas > 0
              const canRename = seen && byArea && !!onRenameArea && g.sub.id !== OTHER
              return (
                <text
                  key={g.sub.id}
                  className="graph-subject"
                  x={g.cx}
                  y={g.nameY}
                  textAnchor="middle"
                  data-fade={fade.areas}
                  style={
                    {
                      fontSize: 16 * view.areaNameSize,
                      '--area-fade': fade.areas,
                      ...(fade.areas === 0 ? { pointerEvents: 'none' } : {})
                    } as CSSProperties
                  }
                  {...(!seen ? { tabIndex: -1, 'aria-hidden': true } : {})}
                  {...(canRename
                    ? {
                        role: 'button',
                        tabIndex: 0,
                        'aria-label': t('graph.map.rename_area', { name: g.sub.name }),
                        'data-rename': true,
                        onClick: () =>
                          setRenaming({ id: g.sub.id, name: g.sub.name, x: g.cx, y: g.nameY }),
                        onKeyDown: (e: ReactKeyboardEvent) => {
                          if (e.key !== 'Enter') return
                          e.preventDefault()
                          setRenaming({ id: g.sub.id, name: g.sub.name, x: g.cx, y: g.nameY })
                        }
                      }
                    : {})}
                >
                  {g.sub.name}
                </text>
              )
            })}
          </g>
          {/* Drawn in screen space, so dots, arrows and labels keep their size at any zoom. */}
          <g>
            {(pinsReady ? links : []).map((l) => {
              if (covered.has(`${l.source}>${l.target}`)) return null
              const a = toScreen(at.get(l.source)!)
              const b = toScreen(at.get(l.target)!)
              const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
              // Stop the arrow at the edge of the conclusion's dot.
              const ex = b.x - ((b.x - a.x) / len) * (dotR + LINK_GAP)
              const ey = b.y - ((b.y - a.y) / len) * (dotR + LINK_GAP)
              const on = lit !== null && (l.source === lit || l.target === lit)
              const dim = !on && (lit !== null || highlight.size > 0)
              return (
                <line
                  key={`${l.source}-${l.target}`}
                  className="graph-link"
                  data-lit={on || undefined}
                  data-dim={dim || undefined}
                  x1={a.x}
                  y1={a.y}
                  x2={ex}
                  y2={ey}
                  markerEnd="url(#graph-arrow)"
                  style={{ strokeWidth: (on ? 1.5 : 1) * view.edgeWidth }}
                />
              )
            })}
            {(pinsReady ? chains : []).map((c) => {
              const pts = c.premises.map((p) => toScreen(at.get(p)!))
              const to = toScreen(at.get(c.conclusion)!)
              const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
              const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
              // The meeting point: 65% of the way from the premises' centre to the conclusion.
              const mx = cx + (to.x - cx) * 0.65
              const my = cy + (to.y - cy) * 0.65
              const len = Math.hypot(to.x - mx, to.y - my) || 1
              const ex = to.x - ((to.x - mx) / len) * (dotR + LINK_GAP)
              const ey = to.y - ((to.y - my) / len) * (dotR + LINK_GAP)
              const on = lit !== null && (c.conclusion === lit || c.premises.includes(lit))
              const dim = !on && (lit !== null || highlight.size > 0)
              const style = { strokeWidth: (on ? 1.5 : 1) * view.edgeWidth }
              return (
                <g key={`chain-${c.id}`}>
                  {c.premises.map((p, i) => (
                    <line
                      key={p}
                      className="graph-link graph-link-premise"
                      data-lit={on || undefined}
                      data-dim={dim || undefined}
                      x1={pts[i].x}
                      y1={pts[i].y}
                      x2={mx}
                      y2={my}
                      style={style}
                    />
                  ))}
                  <line
                    className="graph-link"
                    data-lit={on || undefined}
                    data-dim={dim || undefined}
                    x1={mx}
                    y1={my}
                    x2={ex}
                    y2={ey}
                    markerEnd="url(#graph-arrow)"
                    style={style}
                  />
                  <circle
                    className="graph-meet"
                    data-lit={on || undefined}
                    data-dim={dim || undefined}
                    cx={mx}
                    cy={my}
                    r={2.5 * view.nodeSize}
                  />
                </g>
              )
            })}
            {data.ideas.map((idea) => {
              const w = at.get(idea.id)
              if (!w) return null
              const p = toScreen(w)
              const state = stateOf(idea.id)
              // The idea he is on always shows its name, even where there is no clear room.
              const side =
                sides.get(idea.id) ??
                (state === 'selected' || state === 'hovered' ? 'right' : undefined)
              const lines = labelLines(idea)
              const look = view.labelSize
              const showing = state === 'selected' || state === 'hovered' ? 1 : fade.ideas
              // Known well is a glass bead, learned a dot in a thin ring, fading a dotted ring.
              const ideaIs = ideaLook(idea, today)
              return (
                <g
                  key={idea.id}
                  data-idea={idea.id}
                  data-state={state}
                  role="button"
                  tabIndex={idea.id === tabStop ? 0 : -1}
                  onFocus={() => {
                    setFocusId(idea.id)
                    // A dot reached with the keyboard lights up like one under the pointer.
                    setHovered(idea.id)
                  }}
                  onBlur={() => setHovered((h) => (h === idea.id ? null : h))}
                  onMouseEnter={() => {
                    setHovered(idea.id)
                    rippleAt(idea.id)
                  }}
                  onMouseLeave={() => setHovered((h) => (h === idea.id ? null : h))}
                  aria-label={ideaSpoken(idea)}
                  aria-pressed={idea.id === selected}
                  className="graph-node"
                  transform={`translate(${p.x} ${p.y})`}
                  onClick={() => {
                    if (dragged.current) {
                      dragged.current = false
                      return
                    }
                    onSelect(idea.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(idea.id)
                    } else if (ARROWS[e.key]) {
                      e.preventDefault()
                      moveFocus(idea.id, ARROWS[e.key])
                    }
                  }}
                >
                  <title>{idea.tag ? `${ideaSpoken(idea)} · ${idea.tag}` : ideaSpoken(idea)}</title>
                  <Pebble
                    look={ideaIs}
                    r={dotR}
                    status={idea.dim ? 'dim' : 'solid'}
                    colour={colourOf.get(subjectOf(idea))}
                  />
                  {side && (
                    <text
                      className="graph-label"
                      x={side === 'right' ? dotR + 5 : -(dotR + 5)}
                      y={4 - ((lines.length - 1) * 13 * look) / 2}
                      textAnchor={side === 'right' ? 'start' : 'end'}
                      data-fade={showing}
                      style={{ fontSize: 11 * look, opacity: showing }}
                    >
                      {lines.map((line, i) => (
                        <tspan
                          key={i}
                          x={side === 'right' ? dotR + 5 : -(dotR + 5)}
                          dy={i === 0 ? 0 : 13 * look}
                        >
                          {line}
                        </tspan>
                      ))}
                    </text>
                  )}
                </g>
              )
            })}
            {nextLinks.map((l) => {
              const a = at.get(l.source)
              const b = at.get(l.target)
              if (!a || !b) return null
              const p = toScreen(a)
              const q = toScreen(b)
              return (
                <line
                  key={`next-${l.source}-${l.target}`}
                  className="graph-link graph-link-next"
                  x1={p.x}
                  y1={p.y}
                  x2={q.x}
                  y2={q.y}
                />
              )
            })}
            {nexts.map((n) => {
              const w = at.get(n.key)
              if (!w) return null
              const p = toScreen(w)
              const label = t('graph.map.not_learned_idea', { idea: ideaSpoken(n) })
              return (
                <g
                  key={n.key}
                  data-next={n.id}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  className="graph-node graph-node-next"
                  transform={`translate(${p.x} ${p.y})`}
                  onClick={() => {
                    if (dragged.current) {
                      dragged.current = false
                      return
                    }
                    onSelectNext?.(n.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelectNext?.(n.id)
                    }
                  }}
                >
                  <title>{label}</title>
                  <Pebble look="next" r={dotR} status="next" colour={colourOf.get(n.group)} />
                </g>
              )
            })}
          </g>
        </svg>
        {renaming && onRenameArea && (
          <input
            className="area-rename"
            aria-label={t('graph.map.area_name')}
            autoFocus
            defaultValue={renaming.name}
            style={{ left: renaming.x, top: renaming.y - 18 }}
            onBlur={() => setRenaming(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                // Esc here only cancels the rename, not the graph.
                e.preventDefault()
                e.stopPropagation()
                setRenaming(null)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                const name = e.currentTarget.value.trim()
                if (name && name !== renaming.name) onRenameArea(renaming.id, name)
                setRenaming(null)
              }
            }}
          />
        )}
        {data.ideas.length > 0 && (
          <ul ref={legendRef} className="graph-key" aria-label={t('graph.map.key_label')}>
            <li>
              <KeyDot look="known" />
              {t('graph.map.key_known')}
            </li>
            <li>
              <KeyDot look="learned" />
              {t('graph.map.key_learned')}
            </li>
            <li>
              <KeyDot look="fading" />
              {t('graph.map.key_overdue')}
            </li>
            {nexts.length > 0 && (
              <li>
                <KeyDot look="next" />
                {t('graph.map.key_next')}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
