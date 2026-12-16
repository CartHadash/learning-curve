/**
 * Sittings (before batch 10, run 3). A sitting is one stretch at the desk: he sets how long he
 * usually sits, and may set another time for the sitting he is in. The clock counts only while he
 * is studying, so a sitting's time is time spent on the work, not time the window was open.
 */

/** The times he can choose, in minutes: fives up to an hour, then quarters of an hour up to two. */
export const SITTING_STOPS = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 105, 120] as const
export const DEFAULT_SITTING = 25

/** The last stop of the fine part: 10 to 60 minutes take three quarters of the slider. */
const HOUR = SITTING_STOPS.indexOf(60)
const FINE = 0.75

export const isSitting = (v: unknown): v is number =>
  typeof v === 'number' && (SITTING_STOPS as readonly number[]).includes(v)

/** The nearest time he can choose. */
export function nearestSitting(minutes: number): number {
  return SITTING_STOPS.reduce((best, s) =>
    Math.abs(s - minutes) < Math.abs(best - minutes) ? s : best
  )
}

/** Where a stop sits along the slider, 0 to 1: most people sit for under an hour, so that part gets the room. */
export function stopPlace(index: number): number {
  const last = SITTING_STOPS.length - 1
  const i = Math.max(0, Math.min(last, index))
  return i <= HOUR ? (i / HOUR) * FINE : FINE + ((i - HOUR) / (last - HOUR)) * (1 - FINE)
}

/** The stop nearest a place along the slider. */
export function stopAt(place: number): number {
  let best = 0
  for (let i = 1; i < SITTING_STOPS.length; i++)
    if (Math.abs(stopPlace(i) - place) < Math.abs(stopPlace(best) - place)) best = i
  return best
}

/** The clock ticks in beats: the window says "still studying" this often. */
export const BEAT_SECONDS = 15
/** No studying for this long and the next beat starts a new sitting. */
export const SITTING_GAP_MS = 30 * 60 * 1000
/** He counts as studying for this long after a beat (the start screen's bar breathes meanwhile). */
export const STUDYING_MS = 3 * 60 * 1000

export interface Sitting {
  /** The time set for this sitting, in minutes. */
  minutes: number
  /** Seconds studied in it. Stops at the set time. */
  usedSeconds: number
  /** The time is up; the clock measures nothing more this sitting. */
  over: boolean
  /** When he last studied (ms since 1970); 0: not yet. */
  lastBeat: number
}

export const newSitting = (minutes: number): Sitting => ({
  minutes,
  usedSeconds: 0,
  over: false,
  lastBeat: 0
})

/** One beat of studying: after a long break a new sitting of the usual length starts. */
export function beat(s: Sitting, now: number, usual: number): Sitting {
  const from = s.lastBeat && now - s.lastBeat > SITTING_GAP_MS ? newSitting(usual) : s
  const full = from.minutes * 60
  const used = Math.min(full, from.usedSeconds + BEAT_SECONDS)
  return { ...from, usedSeconds: used, over: used >= full, lastBeat: now }
}

/** Another time for the sitting he is in. A longer one starts a finished clock again. */
export function retime(s: Sitting, minutes: number): Sitting {
  const used = Math.min(s.usedSeconds, minutes * 60)
  return { ...s, minutes, usedSeconds: used, over: used >= minutes * 60 }
}

/** What the tutor is told about the sitting, at the top of a lesson turn. */
export function sittingLine(s: Pick<Sitting, 'minutes' | 'usedSeconds' | 'over'>): string {
  if (s.over)
    return `Sitting: the ${s.minutes} minutes the learner set are up. Finish the step you are on, then stop at its end; the lesson keeps its plan for next time.`
  return `Sitting: ${s.minutes} minutes set by the learner, about ${Math.round(s.usedSeconds / 60)} studied so far.`
}

/**
 * What the tutor is asked while it probes, with study time on: a guess at the lesson's length, for
 * the sitting screen. With study time off nothing asks, since nothing would show the guess.
 */
export const LESSON_LENGTH_LINE =
  'Lesson length: when you call probe_done, add `minutes`, an honest rough guess at how long the whole lesson will take this learner (teaching and checks, not this probe). He sees it beside the time he sets for this sitting, so neither shrink nor pad it.'

/** The sitting as the window sees it. */
export interface SittingView {
  /** The time he usually sits, in minutes (Settings). */
  usual: number
  minutes: number
  usedSeconds: number
  over: boolean
  /** He studied in the last three minutes. */
  studying: boolean
  /** Seconds studied in the lesson asked about, over all its sittings (when one was named). */
  lessonSeconds?: number
}

/**
 * Whether the lesson fits the time he chose for this sitting (sittings, 2026-12-15), from the
 * tutor's rough estimate at the end of the probe. It fits when it needs no more than the time
 * left plus a quarter of the sitting; otherwise it pauses at the end of a step when the time is
 * up. Null without an estimate.
 */
export function sittingFit(
  needMinutes: number | undefined,
  minutes: number,
  usedSeconds = 0
): { fits: boolean; need: number; left: number } | null {
  if (!needMinutes || needMinutes <= 0) return null
  const left = Math.max(0, minutes - Math.round(usedSeconds / 60))
  return { fits: needMinutes <= left + minutes / 4, need: needMinutes, left }
}
