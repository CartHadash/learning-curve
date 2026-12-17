import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type PointerEvent as ReactPointerEvent,
  type RefObject
} from 'react'
import { useTranslation } from 'react-i18next'
import { animate, motion, useMotionValue, useSpring, type MotionValue } from 'motion/react'
import { questionKey, throwKey, type OwnNote } from '../../../core/home/own-notes'
import { TOPIC_WEIGHT, topicColour, weightedOrder, type Topic } from '../../../core/home/topics'
import { useAppearance } from './useAppearance'
import { useHomeNotes } from './useHomeNotes'
import { freeArea, refitNotes, spreadNotes, type Box, type FreeArea } from './notes-layout'
import { newVelocity, stepBodies, type Body } from './notes-motion'
import { localDate } from '../../../core/common/dates'
import { whenLabel } from '../../../core/today/deadlines'
import { useLocale } from '../app/language'
import './home.css'

/**
 * The start screen's margin notes (start screen and living graph design 2026-12-04, goals 1–3):
 * questions to learn and a few of his own reminders, scattered in the empty space around the
 * centre column, spread apart. They drift slowly and bounce off the pane's edges, the column and
 * each other (notes-motion.ts), and lean toward the pointer; a click hands its prompt to the box
 * and never starts anything. Flung off with a quick drag, or its ×, a note is thrown away for good
 * (his pick, 2026-12-17); a slow drag only moves it.
 */

export interface PickedNote {
  prompt: string
  mode: 'teach' | 'practice'
  title: string
  /** Where the note's title was, for the flight into the box. */
  from: DOMRect
  font: { family: string; size: number; style: string; weight: string }
}

/** About six on a 1440 × 900 window: his own first, questions to fill. */
const TARGET = 6
const SWAP_MS = 9000
/** A picked question stays away for this many swaps. */
const AWAY_SWAPS = 4
const FADE_MS = 1200
/** His own note comes back this long after he picked it. */
const OWN_BACK_MS = 6000
const LEAN_REACH = 240
const LEAN_SHARE = 0.14
const LEAN_TILT = 4
const LEAN_SPRING = { stiffness: 90, damping: 18, mass: 0.6 }
/** The sway: from the note's tilt to -0.4 of it, and 3 px up to 3 px down. */
const SWAY_BACK = -0.4
const SWAY_LIFT = 3
/** A drag starts past this many pixels; less is a click. */
const DRAG_START = 6
/** Let go faster than this (px/s) and the note is thrown; slower, it stays where it was dropped. */
const FLING_SPEED = 900
/** …and only after carrying it this far, so a sloppy click never throws a note away. */
const FLING_REACH = 40
const FLY_S = 0.45

interface Question {
  topic: Topic
  title: string
  prompt: string
}

type Item =
  { id: string; kind: 'question'; q: Question } | { id: string; kind: 'own'; note: OwnNote }

interface Shown {
  item: Item
  /** Null while it is being measured, before it has a spot. */
  pos: { x: number; y: number } | null
  size: { w: number; h: number } | null
  leaving: boolean
  hidden: boolean
  sway: Sway
}

/** Each note's own tilt, and how many seconds its sway takes each way. */
interface Sway {
  tilt: number
  period: number
}

function newSway(rand: () => number): Sway {
  const between = (a: number, b: number): number => a + rand() * (b - a)
  return { tilt: between(-3, 3), period: between(5, 8) }
}

/** A small seeded random source, so the first layout can be worked out while rendering. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32
  }
}

const hash = (text: string): number => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

function fresh(item: Item, rand: () => number): Shown {
  return { item, pos: null, size: null, leaving: false, hidden: false, sway: newSway(rand) }
}

/** Questions not on screen and not picked lately, in a random order leaning to the weighted topics. */
function freshQuestions(
  questions: Question[],
  onScreen: Set<string>,
  away: Record<string, number>,
  n: number,
  rand: () => number,
  thrown: ReadonlySet<string>
): Item[] {
  const pool = questions
    .map((q) => ({ id: questionKey(q.title), kind: 'question' as const, q }))
    .filter((it) => !onScreen.has(it.id) && !away[it.id] && !thrown.has(it.id))
  return weightedOrder(pool, (it) => TOPIC_WEIGHT[it.q.topic] ?? 1, rand).slice(0, n)
}

/**
 * Fills the notes back up after some were hidden for want of room: any of his own notes missing
 * comes back, then questions up to about six. Each new one starts unplaced, to be measured and
 * given a spot (or hidden again if there is still no room).
 */
function topUp(
  shown: Shown[],
  own: Item[],
  questions: Question[],
  away: Record<string, number>,
  rand: () => number,
  thrown: ReadonlySet<string>
): Shown[] {
  const onScreen = new Set(shown.map((s) => s.item.id))
  const back = own.filter((it) => !onScreen.has(it.id) && !thrown.has(thrownKeyOf(it)))
  const need = TARGET - shown.length - back.length
  const qs = need > 0 ? freshQuestions(questions, onScreen, away, need, rand, thrown) : []
  if (!back.length && !qs.length) return shown
  return [...shown, ...[...back, ...qs].map((it) => fresh(it, rand))]
}

interface NotesState {
  /** What the notes were last laid out for; a change starts them again. */
  key: string
  shown: Shown[]
  /** Picked questions, and how many more swaps each stays away for. */
  away: Record<string, number>
}

/** The key a note is thrown away by. */
const thrownKeyOf = (item: Item): string =>
  item.kind === 'question' ? item.id : throwKey(item.note)

const ownId = (n: OwnNote): string =>
  n.kind === 'fading'
    ? `fading:${n.ideaId}`
    : n.kind === 'mistake'
      ? `mistake:${n.pattern}`
      : `deadline:${n.key}`

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/** What one placed note hands the shared animation loop. */
interface LiveNote {
  el: HTMLElement
  /** The note inside, which sways. */
  note: HTMLElement | null
  sway: Sway
  pos: { x: number; y: number }
  size: { w: number; h: number }
  lean: { x: MotionValue<number>; y: MotionValue<number>; r: MotionValue<number> }
}

/** The loop's state for one note, kept in a ref so drifting never re-renders anything. */
interface Live extends LiveNote {
  /** Where the note has drifted to: its offset from `pos` is the spot's transform. */
  body: Body
  /** The lean the springs were last sent toward. */
  target: { x: number; y: number; r: number }
}

/** Where a placed note is now: its spot plus how far it has drifted from it. */
function boxOf(s: Shown, live: Map<string, Live>): Box | null {
  if (!s.pos || !s.size) return null
  const b = live.get(s.item.id)?.body
  return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : { ...s.pos, ...s.size }
}

/** How much of the pane's top is taken (the week's piles): the notes are placed under it. */
function clearTop(clear: RefObject<HTMLElement | null> | undefined, pane: DOMRect): number {
  const el = clear?.current
  return el ? Math.max(0, el.getBoundingClientRect().bottom - pane.top) : 0
}

export function MarginNotes(props: {
  column: RefObject<HTMLElement>
  /** Something at the top of the pane the notes keep under (the week's piles). */
  clear?: RefObject<HTMLElement | null>
  onPick(n: PickedNote): void
  /** The box has focus and text in it: the notes slow to half speed. */
  paused?: boolean
}): JSX.Element | null {
  const { t, i18n } = useTranslation()
  const locale = useLocale()
  const { value: appearance } = useAppearance()
  const home = useHomeNotes()
  /** What he threw away: the stored questions, and anything thrown since this screen opened. */
  const [thrownHere, setThrownHere] = useState<string[]>([])
  const storedThrown = (home?.thrown ?? []).join('\n')
  const thrown = useMemo(
    () => new Set([...(storedThrown ? storedThrown.split('\n') : []), ...thrownHere]),
    [storedThrown, thrownHere]
  )
  const thrownRef = useRef(thrown)
  useEffect(() => {
    thrownRef.current = thrown
  }, [thrown])
  const [subjects, setSubjects] = useState<Array<{ name: string; colour: string }>>([])
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32))
  const [state, setState] = useState<NotesState>({ key: '', shown: [], away: {} })
  const shown = state.shown
  const setShown = useCallback(
    (f: (all: Shown[]) => Shown[]): void => setState((st) => ({ ...st, shown: f(st.shown) })),
    []
  )
  const layer = useRef<HTMLDivElement>(null)
  const els = useRef(new Map<string, HTMLElement>())
  const live = useRef(new Map<string, Live>())
  /** The room the notes were last placed in, and the pane's size then. */
  const area = useRef<FreeArea | null>(null)
  const paneSize = useRef<{ w: number; h: number } | null>(null)
  /** What there is to show now (his own notes, the questions), so a refit can fill back up. */
  const wanted = useRef<{ own: Item[]; questions: Question[] } | null>(null)
  const [reduced, setReduced] = useState(reducedMotion)
  const pausedRef = useRef(props.paused)
  useEffect(() => {
    pausedRef.current = props.paused
  }, [props.paused])

  /** A note joins the loop once placed, and leaves it when it goes. A note given a new spot
   * (refit) starts again from there, keeping its speed and heading. */
  const setLive = useCallback((id: string, l: LiveNote | null): void => {
    if (!l) {
      live.current.delete(id)
      return
    }
    const prev = live.current.get(id)
    const v = prev ? { vx: prev.body.vx, vy: prev.body.vy } : newVelocity(Math.random)
    // Its new spot was worked out from where it had drifted to, so it starts there at no offset.
    if (prev) l.el.style.transform = ''
    live.current.set(id, {
      ...l,
      body: { x: l.pos.x, y: l.pos.y, w: l.size.w, h: l.size.h, ...v },
      target: prev?.target ?? { x: 0, y: 0, r: 0 }
    })
  }, [])

  useEffect(() => {
    let on = true
    void window.lc.invoke('subjects:list', undefined).then(
      (list) => on && setSubjects(list ?? []),
      () => undefined
    )
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const change = (): void => setReduced(reducedMotion())
    media?.addEventListener?.('change', change)
    // When the room changes, every placed note stays where it is (scaled to a resized window) and
    // steps out of the column's way; one with no room left there is placed again, or hidden.
    const refit = (resized: boolean): void => {
      const paneEl = layer.current
      const col = props.column.current
      if (!paneEl || !col) return
      const paneRect = paneEl.getBoundingClientRect()
      const room = freeArea(
        paneRect,
        col.getBoundingClientRect(),
        undefined,
        clearTop(props.clear, paneRect)
      )
      area.current = room
      const old = paneSize.current
      const scale =
        resized && old && old.w > 0 && old.h > 0
          ? { x: paneRect.width / old.w, y: paneRect.height / old.h }
          : { x: 1, y: 1 }
      paneSize.current = { w: paneRect.width, h: paneRect.height }
      setState((st) => {
        // A note fading out stays put until it is gone, so its replacement still comes.
        const placed = st.shown.filter((s) => s.pos && s.size && !s.leaving)
        const boxes = placed.map((s) => boxOf(s, live.current)!)
        const spots = refitNotes(boxes, room, scale, Math.random)
        const next = new Map(placed.map((s, i) => [s, { spot: spots[i], box: boxes[i] }]))
        let changed = false
        const kept = st.shown.flatMap((s) => {
          const n = next.get(s)
          if (!n) return [s]
          if (!n.spot) {
            changed = true
            return []
          }
          // Still where it is now: left alone, so it drifts on undisturbed.
          if (n.spot.x === n.box.x && n.spot.y === n.box.y) return [s]
          changed = true
          return [{ ...s, pos: n.spot }]
        })
        // Notes hidden by an earlier, narrower window come back when there may be room again.
        const want = wanted.current
        const shown = want
          ? topUp(kept, want.own, want.questions, st.away, Math.random, thrownRef.current)
          : kept
        return changed || shown !== kept ? { ...st, shown } : st
      })
    }
    let timer = 0
    const resize = (): void => {
      clearTimeout(timer)
      timer = window.setTimeout(() => refit(true), 200)
    }
    window.addEventListener('resize', resize)
    // The column grows with no resize (the box as a prompt types in, the files strip, the week
    // row): any note it now reaches steps out of its way, the rest stay put.
    let grown = 0
    const watch =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            clearTimeout(grown)
            grown = window.setTimeout(() => refit(false), 200)
          })
    const columnEl = props.column.current
    if (columnEl) watch?.observe(columnEl)
    // The piles arrive after the first paint; the notes step out of their way then.
    const clearEl = props.clear?.current
    if (clearEl) watch?.observe(clearEl)
    // The column can also move without changing size (a banner above it closes or opens), which
    // no observer reports: where it sits in the pane is checked a few times a second.
    let at = ''
    const moved = window.setInterval(() => {
      const paneEl = layer.current
      const col = props.column.current
      if (!paneEl || !col) return
      const p = paneEl.getBoundingClientRect()
      const c = col.getBoundingClientRect()
      const now = `${Math.round(c.left - p.left)},${Math.round(c.top - p.top)}`
      if (at && now !== at) refit(false)
      at = now
    }, 250)
    return () => {
      on = false
      media?.removeEventListener?.('change', change)
      window.removeEventListener('resize', resize)
      clearTimeout(timer)
      clearTimeout(grown)
      clearInterval(moved)
      watch?.disconnect()
    }
  }, [props.column, props.clear])

  const on = appearance?.notes === true
  const moving = on && appearance.motion && !reduced
  const topicsKey = (appearance?.topics ?? []).join(',')

  const questions = useMemo(() => {
    const all = t('home.questions', { returnObjects: true }) as Question[]
    const keep = topicsKey ? new Set(topicsKey.split(',')) : null
    return (Array.isArray(all) ? all : []).filter((q) => !keep || keep.has(q.topic))
    // t changes with the language, so the list is always the current language's.
  }, [t, topicsKey])

  const ownKey = (home?.own ?? []).map(ownId).join('|')
  const ownNotes = home?.own
  useEffect(() => {
    wanted.current =
      on && ownNotes
        ? {
            own: ownNotes.map((note) => ({ id: ownId(note), kind: 'own' as const, note })),
            questions
          }
        : null
  }, [on, ownNotes, questions])

  // Start again from scratch when what there is to show changes (a resize only moves the notes,
  // see refit). Worked out while rendering (with a seeded random, so rendering stays pure), not in
  // an effect.
  const key =
    on && home ? `${i18n.language}#${ownKey}#${questions.map((q) => q.title).join('|')}` : ''
  if (state.key !== key) {
    const rand = seeded(seed ^ hash(key))
    const own: Item[] = (home?.own ?? [])
      .map((note): Item => ({ id: ownId(note), kind: 'own', note }))
      .filter((it) => !thrown.has(thrownKeyOf(it)))
    const qs = key
      ? freshQuestions(
          questions,
          new Set(),
          state.away,
          Math.max(0, TARGET - own.length),
          rand,
          thrown
        )
      : []
    setState({
      key,
      shown: key ? [...own, ...qs].map((it) => fresh(it, rand)) : [],
      away: state.away
    })
  }

  // Give every note still being measured a spot off the column, as far from the others (where
  // they have drifted to) as it can.
  useLayoutEffect(() => {
    if (!shown.some((s) => s.pos === null)) return
    const paneEl = layer.current
    const col = props.column.current
    if (!paneEl || !col) return
    const paneRect = paneEl.getBoundingClientRect()
    const room = freeArea(
      paneRect,
      col.getBoundingClientRect(),
      undefined,
      clearTop(props.clear, paneRect)
    )
    area.current = room
    paneSize.current = { w: paneRect.width, h: paneRect.height }
    const taken: Box[] = shown.flatMap((s) => {
      const b = boxOf(s, live.current)
      return b ? [b] : []
    })
    const waiting = shown.filter((s) => s.pos === null)
    const sizes = waiting.map((s) => {
      const r = els.current.get(s.item.id)?.getBoundingClientRect()
      return { w: Math.ceil(r?.width ?? 0), h: Math.ceil(r?.height ?? 0) }
    })
    const spots = spreadNotes(sizes, room, Math.random, taken)
    const placed = new Map(waiting.map((s, i) => [s.item.id, { pos: spots[i], size: sizes[i] }]))
    setShown((all) =>
      all.flatMap((s) => {
        const p = placed.get(s.item.id)
        if (!p) return [s]
        return p.pos ? [{ ...s, pos: p.pos, size: p.size }] : []
      })
    )
  }, [shown, props.column, props.clear, setShown])

  // Every 9 s or so one question fades out and another fades in elsewhere, while he can see
  // them (the window in front) and there is a new one to take its place.
  useEffect(() => {
    if (!on) return
    const timer = window.setInterval(() => {
      if (document.hidden || !document.hasFocus()) return
      setState((st) => {
        const away = Object.fromEntries(
          Object.entries(st.away)
            .map(([id, n]) => [id, n - 1] as const)
            .filter(([, n]) => n > 0)
        )
        const onScreen = new Set(st.shown.map((s) => s.item.id))
        const spare =
          freshQuestions(questions, onScreen, away, 1, Math.random, thrownRef.current).length > 0
        const old = spare
          ? st.shown.find((s) => s.item.kind === 'question' && s.pos && !s.leaving)
          : undefined
        const shown = old
          ? st.shown.map((s) => (s === old ? { ...s, leaving: true } : s))
          : st.shown
        return { ...st, away, shown }
      })
    }, SWAP_MS)
    return () => clearInterval(timer)
  }, [on, questions])

  // A note that has faded out makes way for a new question.
  const leavingIds = shown
    .filter((s) => s.leaving)
    .map((s) => s.item.id)
    .join('|')
  useEffect(() => {
    if (!leavingIds) return
    const timer = window.setTimeout(() => {
      setState((st) => {
        const kept = st.shown.filter((s) => !s.leaving)
        const onScreen = new Set(st.shown.map((s) => s.item.id))
        const gone = st.shown.length - kept.length
        const next = freshQuestions(
          questions,
          onScreen,
          st.away,
          gone,
          Math.random,
          thrownRef.current
        )
        return { ...st, shown: [...kept, ...next.map((it) => fresh(it, Math.random))] }
      })
    }, FADE_MS)
    return () => clearTimeout(timer)
  }, [leavingIds, questions])

  const pick = (s: Shown, title: HTMLElement): void => {
    const { item } = s
    const cs = getComputedStyle(title)
    const day = item.kind === 'own' && item.note.kind === 'deadline' ? weekday(item.note.due) : ''
    const prompt =
      item.kind === 'question'
        ? item.q.prompt
        : item.note.kind === 'fading'
          ? t('home.own.fading_prompt', { name: item.note.name })
          : item.note.kind === 'mistake'
            ? t('home.own.mistake_prompt', { label: item.note.label })
            : t('home.own.deadline_prompt', { title: item.note.title, day })
    props.onPick({
      prompt,
      mode: item.kind === 'own' && item.note.kind === 'mistake' ? 'practice' : 'teach',
      title: title.textContent ?? '',
      from: title.getBoundingClientRect(),
      font: {
        family: cs.fontFamily,
        size: parseFloat(cs.fontSize) || 18,
        style: cs.fontStyle || 'normal',
        weight: cs.fontWeight || '400'
      }
    })
    if (item.kind === 'question') {
      setState((st) => ({
        ...st,
        away: { ...st.away, [item.id]: AWAY_SWAPS },
        shown: st.shown.filter((x) => x.item.id !== item.id)
      }))
      window.setTimeout(() => {
        setState((st) => {
          if (st.shown.some((x) => x.pos === null)) return st
          const onScreen = new Set(st.shown.map((x) => x.item.id))
          const next = freshQuestions(
            questions,
            onScreen,
            st.away,
            1,
            Math.random,
            thrownRef.current
          )
          return { ...st, shown: [...st.shown, ...next.map((it) => fresh(it, Math.random))] }
        })
      }, 600)
    } else {
      // His own note steps away while its prompt is in the box, then comes back.
      setShown((all) => all.map((x) => (x.item.id === item.id ? { ...x, hidden: true } : x)))
      window.setTimeout(
        () =>
          setShown((all) => all.map((x) => (x.item.id === item.id ? { ...x, hidden: false } : x))),
        OWN_BACK_MS
      )
    }
  }

  /** He threw a note away (it has already flown off): it goes for good, and a question takes its place. */
  const throwAway = (s: Shown): void => {
    const key = thrownKeyOf(s.item)
    setThrownHere((list) => (list.includes(key) ? list : [...list, key]))
    void window.lc.invoke('home:throw', { key }).catch(() => undefined)
    const gone = new Set([...thrownRef.current, key])
    setState((st) => ({ ...st, shown: st.shown.filter((x) => x.item.id !== s.item.id) }))
    window.setTimeout(() => {
      setState((st) => {
        if (st.shown.some((x) => x.pos === null)) return st
        const onScreen = new Set(st.shown.map((x) => x.item.id))
        const next = freshQuestions(questions, onScreen, st.away, 1, Math.random, gone)
        return { ...st, shown: [...st.shown, ...next.map((it) => fresh(it, Math.random))] }
      })
    }, 600)
  }

  /** A slow drag dropped the note `dx`, `dy` from where it was: it drifts on from there, kept in
   * the room. False when the notes stand still or it was dropped on the column (a note never
   * sits on the box), and it goes back to its spot instead. */
  const dropAt = (s: Shown, dx: number, dy: number): boolean => {
    const l = live.current.get(s.item.id)
    const room = area.current
    if (!moving || !l || !room) return false
    const { bounds, block } = room
    const x = Math.min(Math.max(l.body.x + dx, bounds.x0), bounds.x1 - l.body.w)
    const y = Math.min(Math.max(l.body.y + dy, bounds.y0), bounds.y1 - l.body.h)
    const onColumn =
      x < block.x1 && x + l.body.w > block.x0 && y < block.y1 && y + l.body.h > block.y0
    if (onColumn) return false
    l.body = { ...l.body, x, y }
    return true
  }

  /** "today", "tomorrow" or the weekday: a deadline note is never more than six days off. */
  const weekday = (due: string): string => whenLabel(due, localDate(), t, locale)

  // One loop moves every note: the drift and bounce, its sway, and a lean toward the pointer. It
  // runs only while the notes may move and the window is in front.
  useEffect(() => {
    /** Every note stands straight again: at once, or easing back on its spring. */
    const straighten = (now: boolean): void => {
      for (const l of live.current.values()) {
        l.target = { x: 0, y: 0, r: 0 }
        for (const v of [l.lean.x, l.lean.y, l.lean.r]) {
          if (now) v.jump(0)
          else v.set(0)
        }
      }
    }
    if (!moving) {
      // Each note sits still at its spot.
      for (const l of live.current.values()) {
        l.body = { ...l.body, x: l.pos.x, y: l.pos.y }
        l.el.style.transform = ''
        if (l.note) l.note.style.transform = ''
      }
      straighten(true)
      return
    }
    let raf = 0
    let last = 0
    let clock = Math.random() * 100
    let pointer: { x: number; y: number } | null = null
    const frame = (now: number): void => {
      raf = 0
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      const step = dt * (pausedRef.current ? 0.5 : 1)
      clock += step
      const notes = [...live.current.values()]
      const room = area.current
      if (room && step > 0) {
        const next = stepBodies(
          notes.map((l) => l.body),
          room,
          step
        )
        notes.forEach((l, i) => (l.body = next[i]))
      }
      const pane = pointer ? layer.current?.getBoundingClientRect() : undefined
      for (const l of notes) {
        const ox = l.body.x - l.pos.x
        const oy = l.body.y - l.pos.y
        // Every frame, in fractions of a pixel: whole-pixel steps a few times a second read as a
        // stutter in a drift this slow.
        l.el.style.transform = `translate3d(${ox.toFixed(2)}px, ${oy.toFixed(2)}px, 0)`
        if (l.note) {
          // Eased back and forth over `period` seconds, as the old CSS sway did.
          const w = l.sway
          const k = (1 - Math.cos((Math.PI * clock) / w.period)) / 2
          const turn = w.tilt + (w.tilt * SWAY_BACK - w.tilt) * k
          const lift = -SWAY_LIFT + 2 * SWAY_LIFT * k
          l.note.style.transform = `rotate(${turn.toFixed(2)}deg) translateY(${lift.toFixed(2)}px)`
        }
        let tx = 0
        let ty = 0
        let tr = 0
        if (pointer && pane) {
          const vx = pointer.x - (pane.left + l.body.x + l.size.w / 2)
          const vy = pointer.y - (pane.top + l.body.y + l.size.h / 2)
          const d = Math.hypot(vx, vy)
          if (d < LEAN_REACH) {
            const f = 1 - d / LEAN_REACH
            tx = vx * LEAN_SHARE * f
            ty = vy * LEAN_SHARE * f
            tr = (vx / LEAN_REACH) * LEAN_TILT * f
          }
        }
        // Springs only get a new target when it has really moved, so they rest when he does.
        if (
          Math.abs(tx - l.target.x) + Math.abs(ty - l.target.y) + Math.abs(tr - l.target.r) >
          0.3
        ) {
          l.target = { x: tx, y: ty, r: tr }
          l.lean.x.set(tx)
          l.lean.y.set(ty)
          l.lean.r.set(tr)
        }
      }
      raf = requestAnimationFrame(frame)
    }
    const start = (): void => {
      if (raf !== 0 || document.hidden || !document.hasFocus()) return
      last = 0
      raf = requestAnimationFrame(frame)
    }
    const stop = (): void => {
      cancelAnimationFrame(raf)
      raf = 0
      // Nothing leans toward a pointer that has gone to another window.
      pointer = null
      straighten(false)
    }
    const visibility = (): void => (document.hidden ? stop() : start())
    const move = (e: PointerEvent): void => {
      pointer = { x: e.clientX, y: e.clientY }
    }
    const out = (e: MouseEvent): void => {
      if (!e.relatedTarget) pointer = null
    }
    window.addEventListener('pointermove', move)
    document.addEventListener('mouseout', out)
    window.addEventListener('focus', start)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', visibility)
    start()
    return () => {
      stop()
      window.removeEventListener('pointermove', move)
      document.removeEventListener('mouseout', out)
      window.removeEventListener('focus', start)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [moving])

  if (!on) return null

  return (
    <div
      ref={layer}
      className="notes-layer"
      data-still={!moving || undefined}
      role="group"
      aria-label={t('home.notes_label')}
    >
      {shown.map((s) => (
        <Note
          key={s.item.id}
          shown={s}
          label={labelOf(s.item)}
          title={titleOf(s.item)}
          colour={colourOf(s.item)}
          onPick={(title) => pick(s, title)}
          onThrow={() => throwAway(s)}
          onDrop={(dx, dy) => dropAt(s, dx, dy)}
          throwLabel={t('home.throw_note', { title: titleOf(s.item) })}
          reduced={reduced}
          measure={(el) => {
            if (el) els.current.set(s.item.id, el)
            else els.current.delete(s.item.id)
          }}
          live={setLive}
        />
      ))}
    </div>
  )

  function labelOf(item: Item): string {
    if (item.kind === 'question') return t(`home.topics.${item.q.topic}`)
    const n = item.note
    if (n.kind === 'fading')
      return n.area
        ? t('home.own.fading_label', { area: n.area })
        : t('home.own.fading_label_plain')
    if (n.kind === 'mistake') return t('home.own.mistake_label', { count: n.count })
    return t('home.own.deadline_label', { day: weekday(n.due) })
  }

  function titleOf(item: Item): string {
    if (item.kind === 'question') return item.q.title
    const n = item.note
    return n.kind === 'fading' ? n.name : n.kind === 'mistake' ? n.label : n.title
  }

  function colourOf(item: Item): string | null {
    if (item.kind === 'question') return topicColour(item.q.topic, subjects)
    const n = item.note
    if (n.kind === 'fading') return 'var(--warning-text)'
    if (n.kind === 'mistake') return 'var(--danger)'
    return n.colour ?? 'var(--accent)'
  }
}

function Note(props: {
  shown: Shown
  label: string
  title: string
  colour: string | null
  onPick(title: HTMLElement): void
  /** Called once it has flown off. */
  onThrow(): void
  /** A slow drag let go `dx`, `dy` away; false sends it back to its spot. */
  onDrop(dx: number, dy: number): boolean
  throwLabel: string
  reduced: boolean
  measure(el: HTMLElement | null): void
  live(id: string, l: LiveNote | null): void
}): JSX.Element {
  const { shown } = props
  const x = useSpring(0, LEAN_SPRING)
  const y = useSpring(0, LEAN_SPRING)
  const r = useSpring(0, LEAN_SPRING)
  const spot = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLSpanElement>(null)
  // The fling: where the drag has carried the note, its spin and fade as it flies off.
  const fx = useMotionValue(0)
  const fy = useMotionValue(0)
  const fr = useMotionValue(0)
  const fo = useMotionValue(1)
  const drag = useRef<{
    id: number
    x: number
    y: number
    moved: boolean
    /** The last few pointer positions, for the speed it was let go at. */
    trail: Array<{ x: number; y: number; t: number }>
  } | null>(null)
  /** A drag just ended: the click that follows it is not a pick. */
  const dragged = useRef(false)
  const flying = useRef(false)

  /** Off it goes along (vx, vy) in px/s, or up and away from the keyboard and the ×. */
  const fly = (vx = 0, vy = -FLING_SPEED * 1.4): void => {
    if (flying.current) return
    flying.current = true
    // Gone once the flight's time is up, on a timer: the animation runs on screen frames, and a
    // window that goes behind another gets none, which would leave the note half thrown.
    const s = props.reduced ? 0.2 : FLY_S
    window.setTimeout(() => props.onThrow(), s * 1000)
    if (props.reduced) {
      void animate(fo, 0, { duration: s })
      return
    }
    const ease = { duration: s, ease: 'easeOut' } as const
    void animate(fx, fx.get() + vx * s, ease)
    void animate(fy, fy.get() + vy * s, ease)
    void animate(fr, (vx >= 0 ? 1 : -1) * 24, ease)
    void animate(fo, 0, ease)
  }

  const back = (): void => {
    void animate(fx, 0, LEAN_SPRING)
    void animate(fy, 0, LEAN_SPRING)
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0 || flying.current) return
    dragged.current = false
    const now = e.timeStamp
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      trail: [{ x: e.clientX, y: e.clientY, t: now }]
    }
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    // Its release was missed (let go outside the window before the drag began).
    if (e.buttons === 0) {
      drag.current = null
      if (d.moved) back()
      return
    }
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_START) return
      d.moved = true
      e.currentTarget.setPointerCapture?.(e.pointerId)
    }
    fx.set(dx)
    fy.set(dy)
    d.trail = [...d.trail, { x: e.clientX, y: e.clientY, t: e.timeStamp }].filter(
      (p) => e.timeStamp - p.t <= 100
    )
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const d = drag.current
    drag.current = null
    if (!d || d.id !== e.pointerId || !d.moved) return
    dragged.current = true
    const first = d.trail[0]
    // Speed over at least a frame, so a twitch between two events never reads as a throw.
    const span = Math.max(1 / 60, (e.timeStamp - first.t) / 1000)
    const vx = (e.clientX - first.x) / span
    const vy = (e.clientY - first.y) / span
    const reach = Math.hypot(e.clientX - d.x, e.clientY - d.y)
    if (reach >= FLING_REACH && Math.hypot(vx, vy) >= FLING_SPEED) {
      fly(vx, vy)
      return
    }
    if (props.onDrop(fx.get(), fy.get())) {
      fx.jump(0)
      fy.jump(0)
    } else back()
  }
  const onPointerCancel = (): void => {
    if (drag.current?.moved) back()
    drag.current = null
  }
  const { pos, size, sway } = shown
  const id = shown.item.id
  const register = props.live
  // Before paint, so a note given a new spot never shows a frame at its old offset.
  useLayoutEffect(() => {
    if (!pos || !size || !spot.current) return
    register(id, {
      el: spot.current,
      note: spot.current.querySelector<HTMLElement>('.note'),
      sway,
      pos,
      size,
      lean: { x, y, r }
    })
  }, [id, pos, size, sway, register, x, y, r])
  useLayoutEffect(() => () => register(id, null), [id, register])

  const own = shown.item.kind === 'own'
  const topic = shown.item.kind === 'question' ? shown.item.q.topic : undefined
  const style = {
    ...(props.colour ? { '--c': props.colour } : {}),
    '--r': `${shown.sway.tilt.toFixed(2)}deg`
  } as CSSProperties

  return (
    <div
      ref={(el) => {
        spot.current = el
        props.measure(el)
      }}
      className="note-spot"
      data-state={!pos ? 'measuring' : shown.leaving || shown.hidden ? 'leaving' : 'shown'}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
    >
      <motion.div className="note-fling" style={{ x: fx, y: fy, rotate: fr, opacity: fo }}>
        <motion.div className="note-lean" style={{ x, y, rotate: r }}>
          <button
            type="button"
            className={`note ${own ? 'note-own' : 'note-question'}`}
            data-topic={topic}
            style={style}
            tabIndex={!pos || shown.leaving || shown.hidden ? -1 : undefined}
            draggable={false}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onKeyDown={(e) => {
              if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault()
                // Focus goes on to the next note, so the keyboard is never left on nothing.
                const notes = [...document.querySelectorAll<HTMLElement>('.note-spot .note')]
                const next = notes[notes.indexOf(e.currentTarget) + 1] ?? notes[0]
                if (next && next !== e.currentTarget) next.focus()
                fly()
              }
            }}
            onClick={() => {
              if (dragged.current) {
                dragged.current = false
                return
              }
              if (!flying.current && title.current) props.onPick(title.current)
            }}
          >
            <span className="note-label">{props.label}</span>
            <span ref={title} className="note-title">
              {props.title}
            </span>
            <svg className="note-mark" viewBox="0 0 90 8" aria-hidden="true">
              <path d="M1 5 C 20 2, 40 7, 60 4 S 85 3, 89 5" />
            </svg>
          </button>
          <button
            type="button"
            className="note-throw"
            aria-label={props.throwLabel}
            tabIndex={!pos || shown.leaving || shown.hidden ? -1 : undefined}
            onClick={() => fly()}
          >
            ×
          </button>
        </motion.div>
      </motion.div>
    </div>
  )
}
