import type { Db } from './connection'
import type { FeatureName, SetupEventName } from '../../core/usage/events'
import { isoWeek } from '../../core/usage/week'

export { isoWeek }

/** One Claude run, as numbers only: no prompt, no reply, no profile data. */
export interface UsageCallRow {
  at: string
  job: string
  model: string | null
  effort: string | null
  input: number | null
  cacheRead: number | null
  cacheWrite: number | null
  output: number | null
  ms: number
  error: string | null
  weekBefore: number | null
  weekAfter: number | null
  lesson: string | null
}

export interface UsageEventRow {
  at: string
  name: string
}

export interface UsageCounterRow {
  name: string
  count: number
}

const RETENTION_DAYS = 180

/** Local numbers about Claude runs, setup steps and features (first-run setup design §7). */
export class UsageRepo {
  constructor(private readonly db: Db) {}

  addCall(r: UsageCallRow): void {
    this.db
      .prepare(
        `INSERT INTO usage_calls (at, job, model, effort, input, cache_read, cache_write, output,
           ms, error, week_before, week_after, lesson)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        r.at,
        r.job,
        r.model,
        r.effort,
        r.input,
        r.cacheRead,
        r.cacheWrite,
        r.output,
        r.ms,
        r.error,
        r.weekBefore,
        r.weekAfter,
        r.lesson
      )
  }

  event(name: SetupEventName, now: Date = new Date()): void {
    this.db
      .prepare('INSERT INTO usage_events (at, name) VALUES (?, ?)')
      .run(now.toISOString(), name)
  }

  /** Counts a feature once in total and once for this ISO week. */
  count(feature: FeatureName, now: Date = new Date()): void {
    const bump = this.db.prepare(
      `INSERT INTO usage_counters (name, count) VALUES (?, 1)
       ON CONFLICT(name) DO UPDATE SET count = count + 1`
    )
    bump.run(feature)
    bump.run(`${feature}@${isoWeek(now)}`)
  }

  /** Drops calls and events older than 180 days. Counters are tiny and stay. */
  prune(now: Date): void {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString()
    this.db.prepare('DELETE FROM usage_calls WHERE at < ?').run(cutoff)
    this.db.prepare('DELETE FROM usage_events WHERE at < ?').run(cutoff)
  }

  calls(): UsageCallRow[] {
    const rows = this.db.prepare('SELECT * FROM usage_calls ORDER BY id').all() as Array<
      Record<string, unknown>
    >
    return rows.map((r) => ({
      at: r.at as string,
      job: r.job as string,
      model: r.model as string | null,
      effort: r.effort as string | null,
      input: r.input as number | null,
      cacheRead: r.cache_read as number | null,
      cacheWrite: r.cache_write as number | null,
      output: r.output as number | null,
      ms: r.ms as number,
      error: r.error as string | null,
      weekBefore: r.week_before as number | null,
      weekAfter: r.week_after as number | null,
      lesson: r.lesson as string | null
    }))
  }

  events(): UsageEventRow[] {
    return this.db
      .prepare('SELECT at, name FROM usage_events ORDER BY id')
      .all() as unknown as UsageEventRow[]
  }

  counters(): UsageCounterRow[] {
    return this.db
      .prepare('SELECT name, count FROM usage_counters ORDER BY name')
      .all() as unknown as UsageCounterRow[]
  }
}
