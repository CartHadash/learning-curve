/**
 * The usage report (first-run setup design §7): what Settings › Your data shows and what
 * Save report… writes. Built only from numbers, fixed names (job kinds, setup steps, features,
 * the programme kind) and dates; anything else that arrives is dropped, so no subject name,
 * lesson title, message, file name or email can reach the file. Lessons are numbered 1, 2, 3 in
 * the order they first called Claude, never named or given their ids.
 */
import type { JobKind } from '../processes/claude-processes'
import { PROGRAMME_KINDS, type ProgrammeKind } from '../profile/profile'
import type { Language } from '../../shared/i18n'
import type { FeatureName, SetupEventName } from './events'
import type { TokenTotals } from './sum'
import { isoWeek } from './week'

/** One recorded Claude run as the report reads it (a `UsageCallRow` fits). */
export interface UsageCall {
  at: string
  job: string
  input: number | null
  cacheRead: number | null
  cacheWrite: number | null
  output: number | null
  ms: number
  weekBefore: number | null
  weekAfter: number | null
  /** The local lesson id, for lesson runs: only ever turned into a number. */
  lesson: string | null
}

export interface UsageReportInput {
  appVersion: string
  macos: string
  language: Language
  programmeKind: ProgrammeKind | null
  subjectCount: number
  calls: UsageCall[]
  events: Array<{ at: string; name: string }>
  counters: Array<{ name: string; count: number }>
  now: Date
}

export type SetupEnd = 'done' | 'skipped' | 'unfinished'

export interface UsageReport {
  app: string | null
  macos: string | null
  language: Language | null
  programmeKind: ProgrammeKind | null
  subjects: number
  setup: { minutes: number | null; ended: SetupEnd | null }
  byJob: Array<{ job: JobKind | 'other'; runs: number; ms: number } & TokenTotals>
  byLesson: Array<{ lesson: number; runs: number } & TokenTotals>
  byWeek: Array<{ week: string; weekPercentMax: number | null } & TokenTotals>
  features: Record<FeatureName, number>
}

/** Every job kind, once; TypeScript refuses to build if one is added to JobKind and not here. */
const JOBS: Record<JobKind, true> = {
  lesson: true,
  side: true,
  demo: true,
  graph: true,
  'paper-import': true,
  'paper-write': true,
  'paper-mark': true,
  'file-label': true,
  'file-read': true,
  compact: true,
  sheet: true,
  tidy: true,
  name: true,
  cue: true,
  setup: true,
  'subject-draft': true
}

const FEATURES: Record<FeatureName, true> = {
  'lesson-started': true,
  'practice-started': true,
  'review-started': true,
  'flashcards-started': true,
  'code-check': true,
  'paper-written': true,
  'paper-marked': true,
  'file-attached': true
}

/** The features in the order the report lists them. */
export const FEATURE_NAMES = Object.keys(FEATURES) as FeatureName[]

const SETUP_STEPS: Record<SetupEventName, true> = {
  'welcome-shown': true,
  'sign-in-started': true,
  'signed-in': true,
  'conversation-started': true,
  'setup-done': true,
  'setup-skipped': true
}

const RETENTION_MS = 180 * 86_400_000

/** A version number such as "1.4.0" or "26.1"; anything else is not one. */
const version = (v: unknown): string | null =>
  typeof v === 'string' && /^\d+(\.\d+){0,3}([-+][0-9A-Za-z.-]{1,20})?$/.test(v) ? v : null

const count = (n: unknown): number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : 0

const zero = (): TokenTotals => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 })

/** The four token figures alone, in their usual order. */
const tokens = (t: TokenTotals): TokenTotals => ({
  input: t.input,
  cacheRead: t.cacheRead,
  cacheWrite: t.cacheWrite,
  output: t.output
})

function addTokens(t: TokenTotals, c: UsageCall): void {
  t.input += count(c.input)
  t.cacheRead += count(c.cacheRead)
  t.cacheWrite += count(c.cacheWrite)
  t.output += count(c.output)
}

/** A recorded time in milliseconds (NaN when it isn't one). */
const time = (at: string): number => Date.parse(at)

function setupOf(events: UsageReportInput['events']): UsageReport['setup'] {
  const steps = events
    .filter((e): e is { at: string; name: SetupEventName } => Object.hasOwn(SETUP_STEPS, e.name))
    .map((e) => ({ name: e.name, t: time(e.at) }))
    .filter((e) => !Number.isNaN(e.t))
    .sort((a, b) => a.t - b.t)
  if (!steps.length) return { minutes: null, ended: null }
  const first = (name: SetupEventName): number | undefined => steps.find((s) => s.name === name)?.t
  const welcome = first('welcome-shown')
  const done = first('setup-done')
  const end = steps.find((s) => s.name === 'setup-done' || s.name === 'setup-skipped')
  const minutes =
    welcome !== undefined && done !== undefined && done >= welcome
      ? Math.round((done - welcome) / 6_000) / 10
      : null
  return {
    minutes,
    ended: !end ? 'unfinished' : end.name === 'setup-done' ? 'done' : 'skipped'
  }
}

export function buildUsageReport(input: UsageReportInput): UsageReport {
  const since = input.now.getTime() - RETENTION_MS
  const calls = input.calls
    .map((c) => ({ c, t: time(c.at) }))
    .filter(({ t }) => !Number.isNaN(t) && t >= since)
    .sort((a, b) => a.t - b.t)

  const jobs = new Map<JobKind | 'other', { runs: number; ms: number } & TokenTotals>()
  const lessons = new Map<string, { lesson: number; runs: number } & TokenTotals>()
  const weeks = new Map<string, { weekPercentMax: number | null } & TokenTotals>()
  for (const { c, t } of calls) {
    const job: JobKind | 'other' = Object.hasOwn(JOBS, c.job) ? (c.job as JobKind) : 'other'
    const j = jobs.get(job) ?? { runs: 0, ms: 0, ...zero() }
    j.runs += 1
    j.ms += count(c.ms)
    addTokens(j, c)
    jobs.set(job, j)

    if (job === 'lesson' && typeof c.lesson === 'string' && c.lesson) {
      const l = lessons.get(c.lesson) ?? { lesson: lessons.size + 1, runs: 0, ...zero() }
      l.runs += 1
      addTokens(l, c)
      lessons.set(c.lesson, l)
    }

    const week = isoWeek(new Date(t))
    const w = weeks.get(week) ?? { ...zero(), weekPercentMax: null }
    addTokens(w, c)
    for (const p of [c.weekBefore, c.weekAfter])
      if (typeof p === 'number' && Number.isFinite(p))
        w.weekPercentMax = Math.max(w.weekPercentMax ?? p, p)
    weeks.set(week, w)
  }

  const features = Object.fromEntries(FEATURE_NAMES.map((f) => [f, 0])) as Record<
    FeatureName,
    number
  >
  // Only the totals: the per-week counters ("name@2026-W49") and any unknown name are left out.
  for (const r of input.counters)
    if (Object.hasOwn(FEATURES, r.name)) features[r.name as FeatureName] = count(r.count)

  return {
    app: version(input.appVersion),
    macos: version(input.macos),
    language: input.language === 'en' || input.language === 'ru' ? input.language : null,
    programmeKind: (PROGRAMME_KINDS as readonly string[]).includes(input.programmeKind as string)
      ? input.programmeKind
      : null,
    subjects: count(input.subjectCount),
    setup: setupOf(input.events),
    byJob: [...jobs]
      .map(([job, j]) => ({ job, runs: j.runs, ...tokens(j), ms: j.ms }))
      .sort((a, b) => b.runs - a.runs || a.job.localeCompare(b.job)),
    byLesson: [...lessons.values()].map((l) => ({ lesson: l.lesson, runs: l.runs, ...tokens(l) })),
    byWeek: [...weeks]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([week, w]) => ({ week, ...tokens(w), weekPercentMax: w.weekPercentMax })),
    features
  }
}
