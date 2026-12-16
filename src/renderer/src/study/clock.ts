/**
 * The window's side of the study clock (run 3). While a study screen is open, the window is in
 * front and he touched something in the last three minutes, a beat goes to the app every fifteen
 * seconds. The app keeps the count; this keeps the last answer for whoever draws the clock.
 */
import { useContext, useEffect, useSyncExternalStore } from 'react'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { BEAT_SECONDS, STUDYING_MS, type SittingView } from '../../../core/study/sitting'

export interface ClockState {
  sitting: SittingView | null
  /** The clock is counting right now: the sand falls. */
  running: boolean
}

let state: ClockState = { sitting: null, running: false }
const watchers = new Set<() => void>()
let screens = 0
let lastInput = 0
let timer: ReturnType<typeof setInterval> | null = null
/** The lesson open now, if a lesson is the study screen: its beats count for it too. */
let lesson: string | undefined
const asked = (): { sessionId?: string } => (lesson ? { sessionId: lesson } : {})

function publish(next: Partial<ClockState>): void {
  const merged = { ...state, ...next }
  if (merged.sitting === state.sitting && merged.running === state.running) return
  state = merged
  watchers.forEach((w) => w())
}

const touched = (): void => {
  lastInput = Date.now()
  if (!state.running) publish({ running: active() })
}
const looked = (): void => publish({ running: active() })

function active(): boolean {
  return screens > 0 && document.hasFocus() && Date.now() - lastInput < STUDYING_MS
}

function take(p: Promise<SittingView>): void {
  void Promise.resolve(p)
    .then((sitting) => {
      if (sitting) publish({ sitting })
    })
    .catch(() => undefined)
}

function tick(): void {
  const on = active()
  publish({ running: on })
  if (on) take(window.lc.invoke('study:beat', asked()))
}

const EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const

function start(): void {
  touched()
  for (const e of EVENTS) window.addEventListener(e, touched, { passive: true })
  window.addEventListener('focus', looked)
  window.addEventListener('blur', looked)
  timer = setInterval(tick, BEAT_SECONDS * 1000)
  take(window.lc.invoke('study:state', asked()))
  publish({ running: active() })
}

function stop(): void {
  for (const e of EVENTS) window.removeEventListener(e, touched)
  window.removeEventListener('focus', looked)
  window.removeEventListener('blur', looked)
  if (timer) clearInterval(timer)
  timer = null
  publish({ running: false })
}

/**
 * Marks the screen it is called from as studying (lesson, practice, flashcards, review). A lesson
 * passes its id, so its clock shows the time spent in that lesson.
 */
export function useStudyScreen(sessionId?: string): void {
  // The lesson is named first, so the clock's first answer is already about it.
  useEffect(() => {
    if (!sessionId) return
    lesson = sessionId
    take(window.lc.invoke('study:state', asked()))
    return () => {
      if (lesson === sessionId) lesson = undefined
    }
  }, [sessionId])
  // With study time switched off (Settings › General) the screen sends no beats at all.
  const { time } = useContext(FirstRunContext)
  useEffect(() => {
    if (!time) return
    if (screens++ === 0) start()
    return () => {
      if (--screens === 0) stop()
    }
  }, [time])
}

const subscribe = (w: () => void): (() => void) => {
  watchers.add(w)
  return () => watchers.delete(w)
}

/** The sitting he is in and whether the clock is counting. */
export function useClock(): ClockState {
  return useSyncExternalStore(subscribe, () => state)
}

/** Another time: for this sitting, or as the usual one. */
export function setSitting(minutes: number, usual = false): void {
  // The answer has no lesson seconds, so the ones shown are kept.
  const keep = state.sitting?.lessonSeconds
  take(
    window.lc
      .invoke('study:set-sitting', { minutes, usual })
      .then((s) => (keep === undefined ? s : { ...s, lessonSeconds: keep }))
  )
}

/** Reads the sitting once, for a screen that only shows it (Settings). */
export function loadSitting(): void {
  take(window.lc.invoke('study:state', asked()))
}
