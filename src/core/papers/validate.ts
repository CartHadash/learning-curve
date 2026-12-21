/**
 * The rules for writing a paper: every part's markscheme adds up to its marks, topics are the
 * ones he asked for, reused past questions come from his own files, and the paper is only
 * finished when its total is close to the target for the time he chose.
 */
import { z } from 'zod'
import { TOOL_SHAPES, type AddQuestionArgs, type PaperDoneArgs } from '../engine/tool-schemas'
import type { PastQuestion, QuestionPart } from './types'

export interface PaperContext {
  topics: string[]
  /** The real questions from his files this paper may reuse, by id. */
  bank: Map<number, PastQuestion>
  /** Past questions already on this paper. */
  used: Set<number>
  allowReuse: boolean
  marksSoFar: number
  targetMarks: number
}

export type PaperCall =
  | {
      name: 'add_question'
      args: AddQuestionArgs
      parts: QuestionPart[]
      reused: PastQuestion | null
      /** The topic it is filed under: his own topic name when it matches one. */
      topic: string
    }
  | { name: 'paper_done'; args: PaperDoneArgs }

/**
 * Marks per minute in IB papers (AA HL Paper 1: 110 marks in 120 minutes), with the Russian
 * subject names too. "CS" must stand as its own word: as a bare ending it would also catch
 * Economics and Statistics.
 */
const RATES: Array<[RegExp, number]> = [
  [/math|математ/i, 110 / 120],
  [/physics|chemistry|biology|физик|хими|биолог/i, 0.7],
  [/business|economics|бизнес|экономик/i, 0.6],
  [/computer|\bcs\b|информатик/i, 0.7]
]

export function targetMarks(minutes: number, subject: string): number {
  const rate = RATES.find(([re]) => re.test(subject))?.[1] ?? 0.8
  return Math.max(1, Math.round(minutes * rate))
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const sum = (parts: QuestionPart[]): number => parts.reduce((n, p) => n + p.marks, 0)

function checkParts(parts: QuestionPart[]): string | null {
  for (const p of parts) {
    const scheme = p.scheme.filter((s) => s.code !== 'AG').reduce((n, s) => n + s.marks, 0)
    if (scheme !== p.marks)
      return `Part ${p.label}: its markscheme gives ${scheme} marks but the part is worth ${p.marks}.`
    if (p.scheme.some((s) => s.code === 'AG' && s.marks !== 0))
      return `Part ${p.label}: an AG point carries 0 marks.`
  }
  const labels = parts.map((p) => p.label)
  if (new Set(labels).size !== labels.length) return 'Each part needs its own label.'
  return null
}

const matches = (topic: string, w: string): boolean =>
  topic.toLowerCase().includes(w.toLowerCase()) || w.toLowerCase().includes(topic.toLowerCase())
const topicOk = (topic: string, wanted: string[]): boolean =>
  !wanted.length || wanted.some((w) => matches(topic, w))
/** "Vectors: lines and planes" is filed under his "Vectors", so totals group by his topics. */
const fileUnder = (topic: string, wanted: string[]): string =>
  wanted.find((w) => matches(topic, w)) ?? topic

export function validatePaperCall(
  name: string,
  raw: unknown,
  ctx: PaperContext
): { ok: true; value: PaperCall } | { ok: false; error: string } {
  if (name !== 'add_question' && name !== 'paper_done') return fail(`Unknown tool "${name}".`)
  const parsed = z.object(TOOL_SHAPES[name]).safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return fail(`Invalid ${name} arguments: ${issue.path.join('.') || 'input'}: ${issue.message}.`)
  }

  const low = Math.floor(ctx.targetMarks * 0.9)
  const high = Math.ceil(ctx.targetMarks * 1.1)
  // A question that overshoots can never be taken off again, so refuse it up front.
  const fits = (marks: number): string | null => {
    if (ctx.marksSoFar + marks <= high) return null
    const left = Math.max(0, high - ctx.marksSoFar)
    return `That question is worth ${marks} marks, but the paper has only ${left} mark${left === 1 ? '' : 's'} left (at most ${high}). ${left ? 'Write a shorter question' : 'Call paper_done'}.`
  }

  if (name === 'paper_done') {
    if (ctx.marksSoFar < low || ctx.marksSoFar > high)
      return fail(
        `The paper has ${ctx.marksSoFar} marks; the target is about ${ctx.targetMarks} (${low}–${high}). ${ctx.marksSoFar < low ? 'Add questions.' : 'It is too long.'}`
      )
    return { ok: true, value: { name, args: parsed.data as unknown as PaperDoneArgs } }
  }

  const a = parsed.data as unknown as AddQuestionArgs
  const parts = (a.parts ?? []) as QuestionPart[]
  if (a.reuse !== undefined) {
    if (!ctx.allowReuse) return fail('This paper is new questions only.')
    const q = ctx.bank.get(a.reuse)
    if (!q)
      return fail(
        'That is not a question from his files for this subject; use an id from find_questions.'
      )
    if (ctx.used.has(q.id)) return fail('That past question is already on this paper.')
    const hasScheme = q.schemeSource !== null && q.parts.length > 0
    if (!hasScheme && !parts.length)
      return fail('This past question has no markscheme yet: give its parts with a scheme.')
    const use = parts.length ? parts : q.parts
    if (sum(use) !== q.marks)
      return fail(`The parts give ${sum(use)} marks but the question is worth ${q.marks}.`)
    const problem = checkParts(use) ?? fits(q.marks)
    if (problem) return fail(problem)
    return {
      ok: true,
      value: { name, args: a, parts: use, reused: q, topic: fileUnder(q.topic, ctx.topics) }
    }
  }

  if (!a.topic || !parts.length) return fail('A new question needs a topic and its parts.')
  if (!topicOk(a.topic, ctx.topics))
    return fail(`Stay within the topics he chose: ${ctx.topics.join(', ')}.`)
  const problem = checkParts(parts) ?? fits(sum(parts))
  if (problem) return fail(problem)
  return {
    ok: true,
    value: { name, args: a, parts, reused: null, topic: fileUnder(a.topic, ctx.topics) }
  }
}
