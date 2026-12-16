/**
 * Reading the reply that retypes a past paper question into parts. Entries are checked one by
 * one, so a malformed part or scheme point is dropped without losing the rest.
 */
import { z } from 'zod'
import type { QuestionPart } from './types'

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

/** Reads a reply that retypes one question as `{"parts": [...]}`, in the part shape the bank
 * stores. Malformed parts are dropped; a reply with no readable parts gives null. */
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
