/**
 * Reads his photographed answers before marking: a turn with read_answer and reading_done that
 * writes out each part as he wrote it and flags what it could not read for certain. The reading
 * then waits for his check beside the photos; marking starts only after he approves it.
 */
import type { PapersRepo } from '../db/papers-repo'
import type { ModelBackend, TurnImage } from './model-backend'
import { failureText } from './model-backend'
import { READ_TOOLS, TOOL_SHAPES } from '../../core/engine/tool-schemas'
import { answerKey } from '../../core/papers/attempt'
import {
  CORRECTION_EXAMPLES,
  correctionExamples,
  questionsToRead,
  unreadParts,
  validateReading
} from '../../core/papers/reading'
import type { PaperAttempt, PaperQuestion, PartReading } from '../../core/papers/types'
import { z } from 'zod'
import readPrompt from './prompts/read-paper.md?raw'
import { tMain } from '../language/i18n'

export class PaperReader {
  private readonly running = new Set<string>()

  constructor(
    private readonly deps: {
      papers: PapersRepo
      backend: ModelBackend
      emit: (a: PaperAttempt) => void
      loadImage: (path: string) => TurnImage
      systemPrompt?: string
    }
  ) {}

  async read(attemptId: string): Promise<void> {
    const { papers, backend } = this.deps
    const attempt = papers.getAttempt(attemptId)
    if (!attempt) throw new Error(tMain('main.engine.papers.attempt_gone'))
    if (this.running.has(attemptId)) throw new Error(tMain('main.engine.papers.already_reading'))
    const paper = papers.getPaper(attempt.paperId)!
    const questions = questionsToRead(attempt, papers.paperQuestions(paper.id))
    this.running.add(attemptId)
    papers.setAttemptStatus(attemptId, 'reading')
    this.emit(attemptId)

    const read = new Map<string, PartReading>()
    let done = false
    try {
      const { text, images } = this.input(attempt, questions)
      const examples = correctionExamples(
        papers.readingCorrections(paper.subject, CORRECTION_EXAMPLES)
      )
      await backend.runTurn({
        systemPrompt: this.deps.systemPrompt ?? readPrompt,
        job: { kind: 'paper-mark', label: tMain('main.engine.papers.job_read') },
        text: `${paper.subject}, ${paper.paper}: "${paper.title}".\n\n${examples ? `${examples}\n\n` : ''}${text}`,
        images,
        resumeId: null,
        model: paper.model,
        effort: paper.effort,
        tools: READ_TOOLS,
        onText: () => undefined,
        onToolCall: async (name, raw) => {
          if (name === 'read_answer') {
            const parsed = z.object(TOOL_SHAPES.read_answer).safeParse(raw)
            if (!parsed.success) return { text: 'Invalid read_answer arguments.', isError: true }
            const v = validateReading(parsed.data, questions)
            if (!v.ok) return { text: v.error, isError: true }
            read.set(answerKey(v.value.questionId, v.value.label), v.value)
            return { text: 'Written out.' }
          }
          if (name === 'reading_done') {
            const left = unreadParts(questions, [...read.values()])
            if (left.length)
              return { text: `Still to write out: ${left.join(', ')}.`, isError: true }
            done = true
            return { text: 'Reading finished.', endTurn: true }
          }
          return { text: `${name} is not used when reading answers.`, isError: true }
        }
      })
      if (done)
        papers.setReading(
          attemptId,
          questions.flatMap((q) =>
            q.parts.map((p) => read.get(answerKey(q.id, p.label))!).filter(Boolean)
          ),
          'read'
        )
      else
        papers.setAttemptStatus(attemptId, 'failed', tMain('main.engine.papers.reading_unfinished'))
    } catch (e) {
      papers.setAttemptStatus(attemptId, 'failed', failureText(e).text)
    } finally {
      this.running.delete(attemptId)
      this.emit(attemptId)
    }
  }

  /** The photographed questions with their parts (no schemes: nothing is marked here). */
  private input(
    a: PaperAttempt,
    questions: PaperQuestion[]
  ): { text: string; images: TurnImage[] } {
    const images: TurnImage[] = []
    const lines: string[] = []
    for (const q of questions) {
      lines.push(`Question ${q.position} (id ${q.id}):`)
      for (const p of q.parts) lines.push(`  Part ${p.label} [${p.marks} marks]: ${p.prompt}`)
      const photos = a.photos[q.id] ?? []
      const first = images.length + 1
      for (const path of photos) images.push(this.deps.loadImage(path))
      lines.push(
        `  His answer: photo${photos.length > 1 ? 's' : ''} ${first}${photos.length > 1 ? `–${images.length}` : ''}.`,
        ''
      )
    }
    return { text: lines.join('\n'), images }
  }

  private emit(attemptId: string): void {
    const a = this.deps.papers.getAttempt(attemptId)
    if (a) this.deps.emit(a)
  }
}
