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
import { selfMarkDraft } from '../../core/papers/reading'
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

  /** Questions being marked while he sits the paper, by "<attemptId>:<questionId>". */
  private readonly asYouGo = new Map<string, Promise<void>>()

  /**
   * Marks a handed-in attempt. Marks he typed himself and marks given while he sat it stay;
   * only the rest is sent to the marker. A fresh marking (after a draft) starts over.
   */
  async mark(attemptId: string): Promise<void> {
    const { papers } = this.deps
    const pending = [...this.asYouGo.entries()].filter(([k]) => k.startsWith(`${attemptId}:`))
    await Promise.allSettled(pending.map(([, p]) => p))
    const attempt = papers.getAttempt(attemptId)
    if (!attempt) throw new Error(tMain('main.engine.papers.attempt_gone'))
    if (this.running.has(attemptId)) throw new Error(tMain('main.engine.papers.already_marking'))
    const paper = papers.getPaper(attempt.paperId)!
    const questions = papers.paperQuestions(paper.id)
    this.running.add(attemptId)
    papers.setAttemptStatus(attemptId, 'marking')
    this.emit(attemptId)

    const keep = attempt.status !== 'draft' ? (attempt.draft ?? []) : []
    const marks = new Map<string, PartMark>(keep.map((m) => [answerKey(m.questionId, m.label), m]))
    const own = selfMarkDraft(questions, attempt.selfMarks ?? {})
    for (const m of own) marks.set(answerKey(m.questionId, m.label), m)
    const left = questions.filter((q) => q.parts.some((p) => !marks.has(answerKey(q.id, p.label))))
    try {
      const done = !left.length || (await this.turn(attempt, left, marks))
      // His own marks stand, even on a question the marker also looked at.
      for (const m of own) marks.set(answerKey(m.questionId, m.label), m)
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

  /**
   * Marks one question while he is still sitting the paper on screen (marked as he goes): its
   * typed answers only, added to the draft. Nothing counts until he confirms the whole paper; a
   * question that could not be marked now is marked with the rest when he hands in.
   */
  markQuestion(attemptId: string, questionId: string): Promise<void> {
    const key = `${attemptId}:${questionId}`
    const running = this.asYouGo.get(key)
    if (running) return running
    const run = (async (): Promise<void> => {
      const { papers } = this.deps
      const attempt = papers.getAttempt(attemptId)
      const q = attempt && papers.paperQuestions(attempt.paperId).find((x) => x.id === questionId)
      if (!attempt || !q || attempt.status !== 'sitting') return
      const marks = new Map<string, PartMark>()
      try {
        if (await this.turn(attempt, [q], marks)) {
          papers.mergeDraft(attemptId, [...marks.values()])
          this.emit(attemptId)
        }
      } catch {
        // Left for the marking at hand-in.
      }
    })().finally(() => this.asYouGo.delete(key))
    this.asYouGo.set(key, run)
    return run
  }

  /** One marking turn over these questions, filling `marks`; true when the marker finished. */
  private async turn(
    attempt: PaperAttempt,
    questions: PaperQuestion[],
    marks: Map<string, PartMark>
  ): Promise<boolean> {
    const { papers, backend } = this.deps
    const paper = papers.getPaper(attempt.paperId)!
    const askedForPattern = new Set<string>()
    let done = false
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
          return { text: 'Marking finished.', endTurn: true }
        }
        return { text: `${name} is not used when marking.`, isError: true }
      }
    })
    return done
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
        const read = a.reading?.find((r) => r.questionId === q.id && r.label === p.label)
        if (read) {
          lines.push(
            `    His handwritten answer, read from his photo and checked by him: ${read.text || '(blank)'}`
          )
          continue
        }
        const ans = a.answers[answerKey(q.id, p.label)]
        const typed = ans?.latex?.trim() ? `$${ans.latex.trim()}$` : ans?.text?.trim()
        lines.push(`    His typed answer: ${typed || '(none typed)'}`)
      }
      // Photos he checked as text are marked from that text, not from the photos again.
      const photos = a.reading?.some((r) => r.questionId === q.id) ? [] : (a.photos[q.id] ?? [])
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
