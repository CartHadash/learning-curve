/**
 * What the learner did inside a visual (visual skills design 2026-12-10, §6; Build B): his
 * answers to the visual's own questions, the settings he tried, how far he stepped, and replays.
 *
 * The page sends a summary of each opening of it (a "run") to the lesson; the app keeps the last
 * few runs with the visual and tells the tutor, with his next turn, a few plain lines about them.
 * The page was written by an AI and runs in a sandbox, so everything it sends is read here as
 * untrusted data: checked field by field, cut to size, and never run. These lines are exploration,
 * not results: nothing here reaches a check, a score, the cards or the graph.
 */

export interface ActivityTry {
  /** What he answered, as the page showed it. */
  a: string
  /** Whether the page marked it right. */
  right: boolean
}
export interface ActivityAsk {
  /** The question, as the page showed it. */
  q: string
  tries: ActivityTry[]
  /** He asked the page to show the answer. */
  shown: boolean
}
export interface ActivityControl {
  name: string
  label: string
  /** The settings he stopped at, in the order he first reached them. */
  tried: string[]
  /** Where he left it. */
  last: string
}
export interface VisualActivity {
  asks: ActivityAsk[]
  controls: ActivityControl[]
  /** The furthest step he went to, of how many; absent when the visual has no steps. */
  steps?: { reached: number; of: number }
  /** How many times he played a watch again. */
  replays: number
}

/** The message type a visual's page sends; DemoCard hears it only from its own frame. */
export const ACTIVITY_MESSAGE = 'lc-visual-activity'

export const ACTIVITY_LIMITS = {
  asks: 6,
  tries: 6,
  controls: 8,
  tried: 12,
  question: 200,
  answer: 80,
  label: 60,
  value: 24,
  name: 40,
  steps: 40,
  replays: 99,
  /** Openings of one visual kept (the lesson and the whole window each count as one). */
  runs: 4,
  /** One visual's line for the tutor, in characters. */
  line: 700,
  /** Visuals told about in one turn: the ones he touched last. */
  visuals: 4
} as const

const L = ACTIVITY_LIMITS

/** One line of plain text: no control characters or line breaks, at most `max` characters. */
function clean(v: unknown, max: number): string | null {
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return null
  // eslint-disable-next-line no-control-regex
  const text = String(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
  const one = text.replace(/\s+/g, ' ').trim()
  if (!one) return null
  return one.length > max ? one.slice(0, max - 1).trimEnd() + '…' : one
}

const count = (v: unknown, max: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? Math.min(v, max) : 0

const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])

function readAsk(v: unknown): ActivityAsk | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const q = clean(o.q, L.question)
  if (!q) return null
  const tries: ActivityTry[] = []
  for (const t of list(o.tries, L.tries)) {
    const a = clean((t as { a?: unknown } | null)?.a, L.answer)
    if (a) tries.push({ a, right: (t as { right?: unknown }).right === true })
  }
  const shown = o.shown === true
  return tries.length || shown ? { q, tries, shown } : null
}

function readControl(v: unknown): ActivityControl | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const name = clean(o.name, L.name)
  const last = clean(o.last, L.value)
  if (!name || !last) return null
  const tried = [
    ...new Set(
      list(o.tried, L.tried)
        .map((t) => clean(t, L.value))
        .filter((t) => t !== null)
    )
  ]
  if (!tried.length) return null
  return { name, label: clean(o.label, L.label) ?? name, tried, last }
}

/**
 * A page's message, checked: `{ type, run, activity }`, with the activity cut to the limits.
 * Null for any other message, or one that says nothing worth telling.
 */
export function readActivity(data: unknown): { run: string; activity: VisualActivity } | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d.type !== ACTIVITY_MESSAGE) return null
  if (typeof d.run !== 'string' || !/^[A-Za-z0-9-]{1,40}$/.test(d.run)) return null
  const activity = checkActivity(d.activity)
  return activity ? { run: d.run, activity } : null
}

/** An activity as sent or as stored, checked and cut to the limits; null if it says nothing. */
export function checkActivity(v: unknown): VisualActivity | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const asks = list(o.asks, L.asks)
    .map(readAsk)
    .filter((a): a is ActivityAsk => a !== null)
  const controls = list(o.controls, L.controls)
    .map(readControl)
    .filter((c): c is ActivityControl => c !== null)
  const s = o.steps as { reached?: unknown; of?: unknown } | undefined
  const of = count(s?.of, L.steps)
  const reached = Math.min(count(s?.reached, L.steps), of)
  const activity: VisualActivity = { asks, controls, replays: count(o.replays, L.replays) }
  if (of > 1 && reached > 1) activity.steps = { reached, of }
  return meaningful(activity) ? activity : null
}

/** Something was answered, moved, stepped through or replayed: a visual only looked at is not. */
function meaningful(a: VisualActivity): boolean {
  return a.asks.length > 0 || a.controls.length > 0 || a.replays > 0 || a.steps !== undefined
}

/** What is kept with a visual: its last few runs, and the line the tutor was last told. */
export interface StoredActivity {
  runs: Array<{ run: string; at: number; activity: VisualActivity }>
  told: string | null
}

/** The stored value, read back safely; an unreadable one starts again empty. */
export function readStored(json: string | null | undefined): StoredActivity {
  const empty: StoredActivity = { runs: [], told: null }
  if (!json) return empty
  let v: unknown
  try {
    v = JSON.parse(json)
  } catch {
    return empty
  }
  if (!v || typeof v !== 'object') return empty
  const o = v as { runs?: unknown; told?: unknown }
  const runs: StoredActivity['runs'] = []
  for (const r of list(o.runs, L.runs)) {
    const x = r as { run?: unknown; at?: unknown; activity?: unknown } | null
    const activity = checkActivity(x?.activity)
    if (typeof x?.run !== 'string' || typeof x.at !== 'number' || !activity) continue
    runs.push({ run: x.run, at: x.at, activity })
  }
  return { runs, told: typeof o.told === 'string' ? o.told : null }
}

/** Adds or replaces one run's summary; only the newest few are kept. */
export function withRun(
  stored: StoredActivity,
  run: string,
  activity: VisualActivity,
  at: number
): StoredActivity {
  const runs = [...stored.runs.filter((r) => r.run !== run), { run, at, activity }]
    .sort((a, b) => a.at - b.at)
    .slice(-L.runs)
  return { ...stored, runs }
}

/** All runs together: questions by their words, controls by name, replays added up. */
export function mergeRuns(runs: StoredActivity['runs']): VisualActivity | null {
  const asks = new Map<string, ActivityAsk>()
  const controls = new Map<string, ActivityControl>()
  let steps: VisualActivity['steps']
  let replays = 0
  for (const { activity: a } of [...runs].sort((x, y) => x.at - y.at)) {
    for (const q of a.asks) {
      const had = asks.get(q.q)
      if (!had) asks.set(q.q, { ...q, tries: [...q.tries] })
      else {
        had.tries = [...had.tries, ...q.tries].slice(0, L.tries)
        had.shown = had.shown || q.shown
      }
    }
    for (const c of a.controls) {
      const had = controls.get(c.name)
      controls.set(c.name, {
        ...c,
        tried: [...new Set([...(had?.tried ?? []), ...c.tried])].slice(0, L.tried)
      })
    }
    if (a.steps) steps = { reached: Math.max(steps?.reached ?? 0, a.steps.reached), of: a.steps.of }
    replays = Math.min(L.replays, replays + a.replays)
  }
  const merged: VisualActivity = {
    asks: [...asks.values()].slice(0, L.asks),
    controls: [...controls.values()].slice(0, L.controls),
    replays
  }
  if (steps) merged.steps = steps
  return meaningful(merged) ? merged : null
}

const quote = (s: string): string => `"${s}"`
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

function askWords(q: ActivityAsk): string {
  const marks = q.tries.map(
    (t, i) =>
      `${i ? 'then ' : ''}${quote(t.a)} (the visual marked it ${t.right ? 'right' : 'wrong'})`
  )
  const parts = marks.length ? [`answered ${quote(q.q)} with ${marks.join(', ')}`] : []
  if (q.shown)
    parts.push(
      marks.length
        ? 'then asked it to show the answer'
        : `asked it to show the answer to ${quote(q.q)}`
    )
  return parts.join(', ')
}

function controlWords(c: ActivityControl): string {
  const label = c.label === c.name ? c.name : `${c.label} (${c.name})`
  if (c.tried.length === 1) return `${label}: set to ${c.tried[0]}`
  return `${label}: stopped at ${c.tried.length} settings (${c.tried.join(', ')}), left at ${c.last}`
}

/** One visual's line for the tutor, plain facts only; null if there is nothing to tell. */
export function activityLine(title: string, activity: VisualActivity | null): string | null {
  if (!activity) return null
  const bits = [
    ...activity.asks.map(askWords),
    ...activity.controls.map(controlWords),
    ...(activity.steps ? [`went to step ${activity.steps.reached} of ${activity.steps.of}`] : []),
    ...(activity.replays ? [`played it again ${times(activity.replays)}`] : [])
  ]
  const line = `- ${quote(clean(title, 80) ?? 'Visual')}: ${bits.join('; ')}.`
  return line.length > L.line ? line.slice(0, L.line - 1) + '…' : line
}

/**
 * The block that rides with his next turn: one line for each visual whose story changed since
 * the tutor was last told, newest first. Null when there is nothing new.
 */
export function activityBlock(lines: readonly string[]): string | null {
  if (!lines.length) return null
  return [
    'In the visuals, so far (exploration only, low weight: he may just have been playing around; the visual marked its own questions and its marking can be wrong; not evidence that he understands or misunderstands anything):',
    ...lines.slice(0, L.visuals)
  ].join('\n')
}
