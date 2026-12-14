/**
 * Reading the reply that splits a past paper into questions. Entries are checked one by one, so a
 * malformed one is dropped without losing the rest; doubtful ones (marks that don't add up,
 * pages outside the file) are kept but flagged for him to check.
 */
import { z } from 'zod'
import type { NewPastQuestion, QuestionPart } from './types'

const schemeShape = z.object({
  code: z.enum(['M', 'A', 'R', 'B', 'AG']),
  marks: z.number().int().min(0).max(20),
  text: z.string()
})
const partShape = z.object({
  label: z.string().min(1),
  prompt: z.string().min(1),
  marks: z.number().int().min(0).max(40),
  kind: z.enum(['math', 'explain']).catch('explain'),
  scheme: z.array(z.unknown()).default([]),
  expectedLatex: z.string().optional()
})
const questionShape = z.object({
  number: z.string().min(1),
  pages: z.tuple([z.number().int(), z.number().int()]),
  topic: z.string().min(1),
  commandTerms: z.array(z.string()).default([]),
  marks: z.number().int().min(0).max(100),
  text: z.string().min(1),
  parts: z.array(z.unknown()).default([]),
  needsCheck: z.boolean().optional()
})

const valid = <T>(shape: z.ZodType<T>, items: unknown[]): T[] =>
  items.flatMap((i) => {
    const r = shape.safeParse(i)
    return r.success ? [r.data] : []
  })

const toParts = (items: unknown[]): QuestionPart[] =>
  valid(partShape, items).map((p) => ({
    label: p.label,
    prompt: p.prompt,
    marks: p.marks,
    kind: p.kind,
    scheme: valid(schemeShape, p.scheme),
    ...(p.expectedLatex ? { expectedLatex: p.expectedLatex } : {})
  }))

function jsonPart(raw: string): string {
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(raw)
  return (fenced ? fenced[1] : raw).trim()
}

export function parseSplit(
  raw: string,
  pageCount: number
): { ok: true; value: NewPastQuestion[] } | { ok: false; error: string } {
  let data: unknown
  try {
    data = JSON.parse(jsonPart(raw))
  } catch {
    return { ok: false, error: 'The reply could not be read as a list of questions.' }
  }
  const top = z.object({ questions: z.array(z.unknown()) }).safeParse(data)
  if (!top.success) return { ok: false, error: 'The reply had no list of questions.' }

  const clamp = (n: number): number => Math.min(Math.max(1, n), Math.max(1, pageCount))
  return {
    ok: true,
    value: valid(questionShape, top.data.questions).map((q) => {
      const parts = toParts(q.parts)
      const from = clamp(Math.min(q.pages[0], q.pages[1]))
      const to = clamp(Math.max(q.pages[0], q.pages[1]))
      const offPages = q.pages[0] !== from || q.pages[1] !== to
      const partsOff = parts.length > 0 && parts.reduce((n, p) => n + p.marks, 0) !== q.marks
      return {
        number: q.number,
        pages: [from, to] as [number, number],
        topic: q.topic,
        commandTerms: q.commandTerms,
        marks: q.marks,
        text: q.text,
        parts,
        schemeSource: null,
        needsCheck: !!q.needsCheck || offPages || partsOff
      }
    })
  }
}

/** Reads a reply that retypes one question as `{"parts": [...]}`, in the same part shape as a
 * split. Malformed parts are dropped; a reply with no readable parts gives null. */
export function parseParts(raw: string): QuestionPart[] | null {
  let data: unknown
  try {
    data = JSON.parse(jsonPart(raw))
  } catch {
    return null
  }
  const top = z.object({ parts: z.array(z.unknown()) }).safeParse(data)
  if (!top.success) return null
  const parts = toParts(top.data.parts)
  return parts.length ? parts : null
}
