/**
 * Marks one attempt: a turn on the paper's model with award and marking_done, given each part's
 * scheme, his typed answers and photos of his working. The result is a draft; nothing counts
 * until he reviews and confirms it (spec §5.3).
 */
import type { PapersRepo } from '../db/papers-repo'
import type { ModelBackend, TurnImage } from './model-backend'
import { failureText } from './model-backend'
import { MARK_TOOLS, type AwardArgs } from '../../core/engine/tool-schemas'
import { answerKey } from '../../core/papers/attempt'
import { unmarkedParts, validateAward } from '../../core/papers/marking'
import type { PaperAttempt, PaperQuestion, PartMark } from '../../core/papers/types'
import { z } from 'zod'
import { TOOL_SHAPES } from '../../core/engine/tool-schemas'
import markPrompt from './prompts/mark-paper.md?raw'
import markPaperMar from './prompts/mark-paper-mar.md?raw'
import { isIb, type StoredProfile } from '../../core/profile/profile'
import { tMain } from '../language/i18n'

/** The marking prompt: the IB mark codes are explained only to an IB learner. */
export function markPromptFor(profile: StoredProfile | null, base: string = markPrompt): string {
  return isIb(profile) ? `${base.trimEnd()}\n\n${markPaperMar.trim()}\n` : base
}

export class PaperMarker {
  private readonly systemPrompt: string
  private readonly running = new Set<string>()

  constructor(
    private readonly deps: {
      papers: PapersRepo
      backend: ModelBackend
      emit: (a: PaperAttempt) => void
      loadImage: (path: string) => TurnImage
      systemPrompt?: string
      /** His learner profile (absent: not IB, so no IB mark codes). */
      profile?: () => StoredProfile | null
      /** The subject's topics, for naming each part's topic. */
      topicsFor?: (subject: string) => Array<{ id: string; name: string }>
    }
  ) {
    this.systemPrompt = deps.systemPrompt ?? markPrompt
  }

  async mark(attemptId: string): Promise<void> {
    const { papers, backend } = this.deps
    const attempt = papers.getAttempt(attemptId)
    if (!attempt) throw new Error(tMain('main.engine.papers.attempt_gone'))
    if (this.running.has(attemptId)) throw new Error(tMain('main.engine.papers.already_marking'))
    const paper = papers.getPaper(attempt.paperId)!
    const questions = papers.paperQuestions(paper.id)
    this.running.add(attemptId)
    papers.setAttemptStatus(attemptId, 'marking')
    this.emit(attemptId)

    const marks = new Map<string, PartMark>()
    const askedForPattern = new Set<string>()
    let done = false
    try {
      const { text, images } = this.input(attempt, questions)
      const topics = this.deps.topicsFor?.(paper.subject) ?? []
      const topicIds = new Set(topics.map((t) => t.id))
      const topicList = topics.length
        ? `Topics (pass the one each part tests as topicId):\n${topics.map((t) => `${t.id}: ${t.name}`).join('\n')}\n\n`
        : ''
      await backend.runTurn({
        systemPrompt: markPromptFor(this.deps.profile?.() ?? null, this.systemPrompt),
        job: { kind: 'paper-mark', label: tMain('main.engine.papers.job_mark') },
        text: `${paper.subject}, ${paper.paper}: "${paper.title}" (${paper.minutes} minutes; he took ${Math.round(attempt.secondsUsed / 60)}).\n\n${topicList}${text}`,
        images,
        resumeId: null,
        model: paper.model,
        effort: paper.effort,
        tools: MARK_TOOLS,
        onText: () => undefined,
        onToolCall: async (name, raw) => {
          if (name === 'award') {
            const parsed = z.object(TOOL_SHAPES.award).safeParse(raw)
            if (!parsed.success) return { text: 'Invalid award arguments.', isError: true }
            const a = parsed.data as AwardArgs
            const v = validateAward(
              a,
              questions,
              topics.length ? topicIds : undefined,
              askedForPattern
            )
            if (!v.ok) {
              // Asked once; if Claude leaves it out again he names it in the review instead.
              if (/mistake pattern/.test(v.error))
                askedForPattern.add(answerKey(a.questionId, a.label))
              return { text: v.error, isError: true }
            }
            marks.set(answerKey(a.questionId, a.label), {
              questionId: a.questionId,
              label: a.label,
              awarded: a.awarded,
              codes: a.codes,
              comment: a.comment,
              lost: a.lost?.trim() ? a.lost.trim() : null,
              topicId: a.topicId && (!topics.length || topicIds.has(a.topicId)) ? a.topicId : null,
              pattern: a.pattern ?? null
            })
            return { text: 'Recorded.' }
          }
          if (name === 'marking_done') {
            const left = unmarkedParts(questions, [...marks.values()])
            if (left.length) return { text: `Still unmarked: ${left.join(', ')}.`, isError: true }
            done = true
            return { text: 'Marking finished.' }
          }
          return { text: `${name} is not used when marking.`, isError: true }
        }
      })
      if (done) papers.setMarks(attemptId, 'draft', this.ordered(questions, marks))
      else
        papers.setAttemptStatus(attemptId, 'failed', tMain('main.engine.papers.marking_unfinished'))
    } catch (e) {
      papers.setAttemptStatus(attemptId, 'failed', failureText(e).text)
    } finally {
      this.running.delete(attemptId)
      this.emit(attemptId)
    }
  }

  /** The paper as the marker reads it, with his answers and photos (in order). */
  private input(
    a: PaperAttempt,
    questions: PaperQuestion[]
  ): { text: string; images: TurnImage[] } {
    const images: TurnImage[] = []
    const lines: string[] = []
    for (const q of questions) {
      lines.push(
        `Question ${q.position} (id ${q.id}), ${q.topic}${q.source ? `, from ${q.source}` : ''}:`
      )
      for (const p of q.parts) {
        lines.push(`  Part ${p.label} [${p.marks} marks]: ${p.prompt}`)
        for (const s of p.scheme)
          lines.push(`    Scheme ${s.code}${s.code === 'AG' ? '' : s.marks}: ${s.text}`)
        const ans = a.answers[answerKey(q.id, p.label)]
        const typed = ans?.latex?.trim() ? `$${ans.latex.trim()}$` : ans?.text?.trim()
        lines.push(`    His typed answer: ${typed || '(none typed)'}`)
      }
      const photos = a.photos[q.id] ?? []
      if (photos.length) {
        const first = images.length + 1
        for (const path of photos) images.push(this.deps.loadImage(path))
        lines.push(
          `  His working for question ${q.position}: photo${photos.length > 1 ? 's' : ''} ${first}${photos.length > 1 ? `–${images.length}` : ''}.`
        )
      }
      lines.push('')
    }
    return { text: lines.join('\n'), images }
  }

  private ordered(questions: PaperQuestion[], marks: Map<string, PartMark>): PartMark[] {
    return questions.flatMap((q) =>
      q.parts.map((p) => marks.get(answerKey(q.id, p.label))).filter((m): m is PartMark => !!m)
    )
  }

  private emit(attemptId: string): void {
    const a = this.deps.papers.getAttempt(attemptId)
    if (a) this.deps.emit(a)
  }
}
