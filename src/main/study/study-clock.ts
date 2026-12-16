/**
 * The study clock (before batch 10, run 3). The window sends a beat every few seconds while he is
 * studying (window in front, on a study screen, input in the last three minutes). Each beat adds
 * to the day's seconds in the database and to the sitting he is in, which lives only in memory: a
 * new start of the app, or half an hour away, is a new sitting. A beat from a lesson also adds to
 * that lesson's own seconds (sessions.study_seconds), which its clock shows.
 */
import type { Db } from '../db/connection'
import {
  BEAT_SECONDS,
  DEFAULT_SITTING,
  STUDYING_MS,
  beat,
  isSitting,
  newSitting,
  retime,
  type Sitting,
  type SittingView
} from '../../core/study/sitting'

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }

export class StudyClock {
  private sitting: Sitting

  constructor(
    private readonly deps: {
      db: Db
      settings: Settings
      today: () => string
      now?: () => number
      /** Study time is on (Settings › General); off, beats count nothing and the tutor hears nothing. */
      counting?: () => boolean
    }
  ) {
    this.sitting = newSitting(this.usual())
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  usual(): number {
    const n = Number(this.deps.settings.get('sitting_minutes'))
    return isSitting(n) ? n : DEFAULT_SITTING
  }

  /** His usual time. A sitting not yet begun takes it at once. */
  setUsual(minutes: number): SittingView {
    this.deps.settings.set('sitting_minutes', String(minutes))
    if (!this.sitting.lastBeat) this.sitting = newSitting(minutes)
    return this.view()
  }

  /** Another time for this sitting only. */
  setSitting(minutes: number): SittingView {
    this.sitting = retime(this.sitting, minutes)
    return this.view()
  }

  private counting(): boolean {
    return this.deps.counting?.() ?? true
  }

  beat(sessionId?: string): SittingView {
    if (!this.counting()) return this.view(sessionId)
    this.sitting = beat(this.sitting, this.now(), this.usual())
    this.deps.db
      .prepare(
        `INSERT INTO study_time (day, seconds) VALUES (?, ?)
         ON CONFLICT(day) DO UPDATE SET seconds = seconds + excluded.seconds`
      )
      .run(this.deps.today(), BEAT_SECONDS)
    if (sessionId)
      this.deps.db
        .prepare('UPDATE sessions SET study_seconds = study_seconds + ? WHERE id = ?')
        .run(BEAT_SECONDS, sessionId)
    return this.view(sessionId)
  }

  /** The sitting; with a lesson's id, also the seconds studied in that lesson. */
  view(sessionId?: string): SittingView {
    const s = this.sitting
    const lesson = sessionId
      ? (this.deps.db
          .prepare('SELECT study_seconds AS n FROM sessions WHERE id = ?')
          .get(sessionId) as { n: number } | undefined)
      : undefined
    return {
      ...(lesson ? { lessonSeconds: lesson.n } : {}),
      usual: this.usual(),
      minutes: s.minutes,
      usedSeconds: s.usedSeconds,
      over: s.over,
      studying: s.lastBeat > 0 && this.now() - s.lastBeat < STUDYING_MS
    }
  }

  /** The sitting, once he has studied in it: what the tutor is told. */
  current(): Sitting | null {
    return this.counting() && this.sitting.lastBeat ? this.sitting : null
  }

  /** Whole minutes studied on each day from `fromDay` up to, not including, `toDay`. */
  minutesBetween(fromDay: string, toDay: string): Map<string, number> {
    const rows = this.deps.db
      .prepare('SELECT day, seconds FROM study_time WHERE day >= ? AND day < ?')
      .all(fromDay, toDay) as Array<{ day: string; seconds: number }>
    return new Map(rows.map((r) => [r.day, Math.round(r.seconds / 60)]))
  }
}
