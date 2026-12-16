/**
 * Writes one paper: a turn on the paper's own model with find_questions (real questions from his
 * files), add_question and paper_done. Each question is checked as it comes (marks, scheme, topic,
 * reuse) and saved at once, so a failed turn keeps what was accepted and Retry carries on from
 * there. A real question is retyped from its page the first time a paper takes it.
 */
import type { PapersRepo } from '../db/papers-repo'
import type { ModelBackend } from './model-backend'
import { failureText } from './model-backend'
import { PAPER_TOOLS, TOOL_SHAPES, type FindQuestionsArgs } from '../../core/engine/tool-schemas'
import { z } from 'zod'
import { formatFound } from '../../core/papers/found'
import { checkRetype } from '../../core/pipeline/retype-check'
import type { TopicRef } from '../../core/pipeline/labels'
import { styleProfile, styleText } from '../../core/papers/style'
import { targetMarks, validatePaperCall } from '../../core/papers/validate'
import type { Paper, PastQuestion, QuestionPart } from '../../core/papers/types'
import writePrompt from './prompts/write-paper.md?raw'
import { tMain } from '../language/i18n'

export class PaperWriter {
  private readonly running = new Set<string>()
  private readonly systemPrompt: string

  constructor(
    private readonly deps: {
      papers: PapersRepo
      backend: ModelBackend
      emit: (p: Paper) => void
      systemPrompt?: string
      /** Retypes a real question the first time a paper takes it (absent: used as stored). */
      retyper?: { ensure(questionId: number): Promise<PastQuestion> }
      /** His subjects, to find a paper's subject id and its topic codes. */
      subjects?: { idOf(name: string): string | null; topics(subjectId: string): TopicRef[] }
    }
  ) {
    this.systemPrompt = deps.systemPrompt ?? writePrompt
  }

  async write(paperId: string): Promise<void> {
    const { papers, backend } = this.deps
    const paper = papers.getPaper(paperId)
    if (!paper) throw new Error(tMain('main.engine.papers.paper_gone'))
    if (this.running.has(paperId)) throw new Error(tMain('main.engine.papers.already_writing'))
    if (paper.status === 'ready') return // finished: a stray Retry must not write more
    this.running.add(paperId)
    papers.setPaperStatus(paperId, 'writing')
    this.emit(paperId)

    const target = targetMarks(paper.minutes, paper.subject)
    const allowReuse = paper.mix !== 'new'
    const subjectId = this.deps.subjects?.idOf(paper.subject) ?? ''
    /** Real questions this turn has taken a look at, by id, retyped once found worth adding. */
    const bank = new Map<number, PastQuestion>()
    let finds = 0
    const used = new Set(
      papers
        .paperQuestions(paperId)
        .map((q) => q.pastQuestionId)
        .filter((x): x is number => x !== null)
    )
    let finished = false

    try {
      await backend.runTurn({
        systemPrompt: this.systemPrompt,
        job: { kind: 'paper-write', label: tMain('main.engine.papers.job_write') },
        text: this.header(paper, target, subjectId),
        images: [],
        resumeId: null,
        model: paper.model,
        effort: paper.effort,
        tools: PAPER_TOOLS,
        onText: () => undefined,
        onToolCall: async (name, args) => {
          if (name === 'find_questions') {
            if (!allowReuse) return { text: 'This paper is new questions only.', isError: true }
            if (++finds > MAX_FINDS)
              return { text: 'That is enough searching: write new questions for the rest.' }
            const a = z.object(TOOL_SHAPES.find_questions).safeParse(args)
            if (!a.success) return { text: 'Invalid find_questions arguments.', isError: true }
            return { text: this.find(paper, subjectId, a.data, used) }
          }
          const reuse = (args as { reuse?: unknown } | null)?.reuse
          if (name === 'add_question' && allowReuse && typeof reuse === 'number') {
            const q = await this.take(paper, subjectId, reuse)
            if (q) bank.set(q.id, q)
            const given = (args as { parts?: unknown[] }).parts
            if (q && !used.has(q.id) && !hasScheme(q) && !given?.length)
              return { text: needsScheme(q), isError: true }
          }
          const v = validatePaperCall(name, args, {
            topics: paper.topics,
            bank,
            used,
            allowReuse,
            marksSoFar: papers.paperMarks(paperId),
            targetMarks: target
          })
          if (!v.ok) return { text: v.error, isError: true }
          if (v.value.name === 'paper_done') {
            finished = true
            return { text: 'The paper is finished.', endTurn: true }
          }
          const { reused, topic } = v.value
          const parts = reused ? asPrinted(v.value.parts, reused) : v.value.parts
          papers.addPaperQuestion(paperId, {
            topic,
            parts,
            pastQuestionId: reused?.id ?? null,
            source: reused
              ? // Claude gave the parts itself, so the scheme is Claude's, not the official one.
                `${this.source(reused)}${v.value.args.parts?.length ? ' (markscheme written by Claude)' : ''}`
              : null
          })
          if (reused) used.add(reused.id)
          this.emit(paperId)
          return {
            text: `Added. The paper now has ${papers.paperMarks(paperId)} of about ${target} marks.`
          }
        }
      })
      if (finished) {
        papers.setPaperStatus(paperId, 'ready')
        // Each real question counts one more use, so the next paper prefers others.
        papers.markUsed(
          papers
            .paperQuestions(paperId)
            .map((q) => q.pastQuestionId)
            .filter((x): x is number => x !== null),
          new Date().toISOString()
        )
      } else
        papers.setPaperStatus(paperId, 'failed', tMain('main.engine.papers.writing_unfinished'))
    } catch (e) {
      papers.setPaperStatus(paperId, 'failed', failureText(e).text)
    } finally {
      this.running.delete(paperId)
      this.emit(paperId)
    }
  }

  private source(q: PastQuestion): string {
    const p = this.deps.papers.getPastPaper(q.pastPaperId)
    return p ? `${p.session} ${p.paper}, question ${q.number}` : `Past question ${q.number}`
  }

  /** find_questions: his real questions for this paper's subject, least used first. */
  private find(paper: Paper, subjectId: string, a: FindQuestionsArgs, used: Set<number>): string {
    const { papers } = this.deps
    const found = papers.findQuestions({
      subjectId,
      subject: paper.subject,
      topics: a.topics,
      marks: a.marks,
      level: a.level,
      limit: a.limit ?? 8,
      excludeIds: [...used]
    })
    return formatFound(found, (q) => papers.getPastPaper(q.pastPaperId)?.session ?? '')
  }

  /** A real question the paper may take: from a paper or bank of this subject, retyped once. */
  private async take(paper: Paper, subjectId: string, id: number): Promise<PastQuestion | null> {
    const { papers } = this.deps
    const q = papers.getPastQuestion(id)
    const from = q ? papers.getPastPaper(q.pastPaperId) : null
    if (!q || !from || (from.kind !== 'paper' && from.kind !== 'bank')) return null
    const mine = papers.findQuestions({ subjectId, subject: paper.subject, limit: 1, ids: [id] })
    if (!mine.length) return null
    let got = q
    try {
      got = (await this.deps.retyper?.ensure(id)) ?? q
    } catch {
      // No retype this time: the model writes its parts from the text it is shown.
    }
    // A question whose total wasn't printed takes the total of its retyped parts.
    const retyped = got.retype?.reduce((n, p) => n + p.marks, 0) ?? 0
    return got.marks || !retyped ? got : { ...got, marks: retyped }
  }

  private header(paper: Paper, target: number, subjectId: string): string {
    const { papers } = this.deps
    const subjectBank = papers
      .listPastPapers()
      .filter((p) => p.subject === paper.subject)
      .flatMap((p) => papers.pastQuestions(p.id))
    const so = papers.paperQuestions(paperId(paper))
    const lines = [
      `Paper: ${paper.subject}, ${paper.paper}. ${paper.minutes} minutes, ${paper.calculator ? 'calculator allowed' : 'no calculator'}.`,
      `Topics: ${paper.topics.length ? paper.topics.join(', ') : 'any in the syllabus'}.`,
      `Target: about ${target} marks.`,
      scopeLine(paper),
      `His description: ${paper.description || '(none)'}`,
      '',
      'Style of his past papers:',
      styleText(styleProfile(subjectBank))
    ]
    if (paper.mix === 'new') lines.push('', 'Write new questions only.')
    else {
      const topics = subjectId ? (this.deps.subjects?.topics(subjectId) ?? []) : []
      lines.push(
        '',
        paper.mix === 'past'
          ? 'Build the paper mostly from real questions in his files: look for them with find_questions, then add them with reuse. Write new questions only where none fit.'
          : 'Mix in some real questions from his files: look for them with find_questions, then add them with reuse.',
        'Prefer real questions he has not used yet (find_questions lists the least used first), on the topics of the scope.'
      )
      if (topics.length)
        lines.push(
          'His syllabus topics (code: name), for find_questions:',
          ...topics.slice(0, 120).map((t) => `${t.code}: ${t.name}`)
        )
    }
    if (so.length)
      lines.push(
        '',
        `Already on the paper: ${so.length} ${so.length === 1 ? 'question' : 'questions'}, ${papers.paperMarks(paper.id)} marks. Carry on from there.`
      )
    return lines.join('\n')
  }

  private emit(paperId: string): void {
    const p = this.deps.papers.getPaper(paperId)
    if (p) this.deps.emit(p)
  }
}

const paperId = (p: Paper): string => p.id

/** What the paper covers, as he chose it on the form. */
function scopeLine(p: Paper): string {
  const topics = p.topics.join(', ')
  if (p.scope === 'weak' && topics)
    return `Scope: his weak spots (${topics}). Give them most of the marks, as exam-style questions; one that links a weak spot to another topic is welcome.`
  if (p.scope === 'topic' && topics)
    return `Scope: one topic only (${topics}). Every question tests it.`
  return 'Scope: a full mock of this paper, spread across the syllabus the way the real exam is.'
}

/** find_questions calls one turn may make, so a confused turn can't run on. */
const MAX_FINDS = 8

const hasScheme = (q: PastQuestion): boolean => q.schemeSource !== null && q.parts.length > 0

/** The parts as printed, for the model to add a markscheme to. */
function needsScheme(q: PastQuestion): string {
  const parts = q.retype?.length ? q.retype : null
  const body = parts
    ? parts.map((p) => `(${p.label}) [${p.marks}] ${p.prompt}`).join('\n')
    : q.text.slice(0, 3000)
  return [
    `Question ${q.id} has no markscheme yet. Here it is as printed (${q.marks || '?'} marks):`,
    body,
    '',
    'Call add_question again with reuse and its parts, keeping these labels, prompts and marks, each part with a markscheme you write.'
  ].join('\n')
}

/** A real question keeps its own wording: prompts come from its checked retype where labels match. */
function asPrinted(parts: QuestionPart[], q: PastQuestion): QuestionPart[] {
  if (!q.retype?.length || !checkRetype(q.text, q.retype, q.marks || null).ok) return parts
  const printed = new Map(q.retype.map((p) => [p.label, p]))
  return parts.map((p) => {
    const r = printed.get(p.label)
    return r
      ? {
          ...p,
          prompt: r.prompt,
          ...(r.expectedLatex && !p.expectedLatex ? { expectedLatex: r.expectedLatex } : {})
        }
      : p
  })
}
