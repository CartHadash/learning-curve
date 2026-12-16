/**
 * Keeps only the answer fields the app understands, with the right types and sizes. Everything the
 * window sends as an answer passes through here before it is stored or shown to Claude.
 */
import { isLanguage } from '../code/languages'
import type { Answer } from '../types'

/** Photos of working one answer can carry: a few pages, each kept small enough that ten fit in
 * one message to the tutor (uploads.ts). */
export const MAX_PHOTOS_PER_ANSWER = 10

const MAX_CODE = 100_000
const MAX_OUTPUT = 64 * 1024

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

export function cleanAnswer(v: unknown): Answer {
  if (!isObject(v)) throw new Error('Missing answer.')
  const a: Answer = {}
  if (typeof v.choiceIndex === 'number') a.choiceIndex = v.choiceIndex
  if (typeof v.latex === 'string') a.latex = v.latex
  if (typeof v.text === 'string') a.text = v.text
  if (Array.isArray(v.photoPaths))
    a.photoPaths = v.photoPaths
      .filter((p): p is string => typeof p === 'string')
      .slice(0, MAX_PHOTOS_PER_ANSWER)
  if (typeof v.confidence === 'number') a.confidence = v.confidence
  if (v.dontKnow === true) a.dontKnow = true
  if (v.justTell === true) a.justTell = true
  if (typeof v.thinking === 'string') a.thinking = v.thinking
  if (typeof v.readingThinking === 'string') a.readingThinking = v.readingThinking
  // A trace table: his rows and the real trace (sizes capped; the real one comes from the runner).
  if (isObject(v.trace) && Array.isArray(v.trace.rows)) {
    const cell = (c: unknown): string => (typeof c === 'string' ? c.slice(0, 120) : '')
    const row = (r: unknown): string[] => (Array.isArray(r) ? r.slice(0, 8).map(cell) : [])
    a.trace = { rows: v.trace.rows.slice(0, 80).map(row) }
    if (Array.isArray(v.trace.variables))
      a.trace.variables = v.trace.variables.slice(0, 6).map(cell)
    if (typeof v.trace.stopped === 'string') a.trace.stopped = v.trace.stopped.slice(0, 300)
    const real = v.trace.real
    if (isObject(real) && Array.isArray(real.variables) && Array.isArray(real.rows)) {
      a.trace.real = {
        variables: real.variables.slice(0, 6).map(cell),
        rows: real.rows
          .slice(0, 300)
          .filter(isObject)
          .map((r) => ({
            values: Array.isArray(r.values) ? r.values.slice(0, 6).map(cell) : [],
            output: typeof r.output === 'string' ? r.output.slice(0, 500) : ''
          }))
      }
      if (typeof real.error === 'string') a.trace.real.error = real.error.slice(0, 500)
      if (real.truncated === true) a.trace.real.truncated = true
    }
  }
  // A code answer: his code, a language the editor knows, and the last run (or null: not run).
  if (typeof v.code === 'string' && v.code.length <= MAX_CODE && isLanguage(v.language)) {
    a.code = v.code
    a.language = v.language
    const r = v.run
    if (r === null || r === undefined) a.run = null
    else if (isObject(r) && typeof r.output === 'string' && typeof r.ok === 'boolean') {
      a.run = { output: r.output.slice(0, MAX_OUTPUT), ok: r.ok }
      if (typeof r.timedOut === 'boolean') a.run.timedOut = r.timedOut
      if (r.missing === true) a.run.missing = true
      if (Array.isArray(r.tests))
        a.run.tests = r.tests
          .filter((t): t is Record<string, unknown> => isObject(t))
          .filter((t) => typeof t.name === 'string' && typeof t.ok === 'boolean')
          .slice(0, 10)
          .map((t) => ({
            name: (t.name as string).slice(0, 80),
            ok: t.ok as boolean,
            ...(typeof t.message === 'string' ? { message: t.message.slice(0, 500) } : {})
          }))
    } else a.run = null
  }
  return a
}
