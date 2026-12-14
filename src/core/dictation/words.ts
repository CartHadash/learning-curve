/**
 * Dictation (run 4): the rules that need no microphone. Which language to listen in, how the
 * words that come back join what he already typed, and how sound is packed for the helper.
 */

/** Where the dot lives: inside the message box, or travelling slowly around its edge. */
export type DotPlace = 'inside' | 'orbit'
/** The language he speaks in: the app's own, or one he picked. */
export type DictationLanguage = 'app' | 'en' | 'ru'

export interface DictationPrefs {
  place: DotPlace
  language: DictationLanguage
}

export const DEFAULT_PREFS: DictationPrefs = { place: 'inside', language: 'app' }

export const DOT_PLACES: readonly DotPlace[] = ['inside', 'orbit']
export const DICTATION_LANGUAGES: readonly DictationLanguage[] = ['app', 'en', 'ru']

export const isDotPlace = (v: unknown): v is DotPlace => DOT_PLACES.includes(v as DotPlace)
export const isDictationLanguage = (v: unknown): v is DictationLanguage =>
  DICTATION_LANGUAGES.includes(v as DictationLanguage)

/** The language tags the helper is ever asked for. */
export const LOCALES = ['en-US', 'ru-RU'] as const
export type DictationLocale = (typeof LOCALES)[number]
export const isLocale = (v: unknown): v is DictationLocale => LOCALES.includes(v as DictationLocale)

export function localeFor(language: DictationLanguage, appLanguage: string): DictationLocale {
  const lang = language === 'app' ? appLanguage : language
  return lang.startsWith('ru') ? 'ru-RU' : 'en-US'
}

/** What went wrong, in a word the window can turn into a sentence. */
export type DictationProblem = 'mic' | 'no_model' | 'unsupported' | 'failed'

/** One line from the helper, as the window receives it. */
export type DictationEvent =
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'end' }
  | { type: 'error'; code: DictationProblem }

/** Reads one line the helper wrote. Anything unexpected is dropped. */
export function parseLine(line: string): DictationEvent | null {
  let o: unknown
  try {
    o = JSON.parse(line)
  } catch {
    return null
  }
  if (typeof o !== 'object' || o === null) return null
  const { type, text, code } = o as Record<string, unknown>
  if (type === 'ready' || type === 'end') return { type }
  if ((type === 'partial' || type === 'final') && typeof text === 'string') return { type, text }
  if (type === 'error')
    return { type, code: code === 'no_model' || code === 'unsupported' ? code : 'failed' }
  return null
}

/** What has been heard since the dot was pressed: words that are settled, and words still moving. */
export interface Heard {
  settled: string
  moving: string
}

export const NOTHING_HEARD: Heard = { settled: '', moving: '' }

const glue = (a: string, b: string): string => {
  const next = b.trim()
  if (!next) return a
  return !a || /\s$/.test(a) ? a + next : `${a} ${next}`
}

export function hear(h: Heard, e: DictationEvent): Heard {
  if (e.type === 'partial') return { ...h, moving: e.text }
  if (e.type === 'final') return { settled: glue(h.settled, e.text), moving: '' }
  return h
}

/** The box's text: what he had before, then what was heard. */
export const withHeard = (before: string, h: Heard): string =>
  glue(glue(before, h.settled), h.moving)

/** Sound as the helper wants it: 16-bit samples from the browser's -1…1 numbers. */
export function toPcm16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    out[i] = Math.round(s * 32767)
  }
  return out
}

/**
 * How loud a piece of sound is, 0 to 1, for the ripples around the dot. Speech at a normal
 * distance sits near the middle; silence is 0.
 */
export function loudness(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (const s of samples) sum += s * s
  const rms = Math.sqrt(sum / samples.length)
  // Quiet room ≈ 0.003, speech ≈ 0.03 to 0.2: a square root lifts soft speech into view.
  return Math.max(0, Math.min(1, Math.sqrt(Math.max(0, rms - 0.004) * 6)))
}

/** The helper takes sound at this rate, one channel. */
export const SAMPLE_RATE = 16_000
/** No single piece of sound from the window may be larger than this (one second). */
export const MAX_PIECE_BYTES = SAMPLE_RATE * 2
