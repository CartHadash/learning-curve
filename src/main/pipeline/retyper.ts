/**
 * Retypes a past question the first time a paper uses it: one small toolless request with the
 * question's own text, read back into parts and checked against the page. The retype, whether the
 * question has a figure, and where its picture is cut from the page are stored, so each question
 * costs one request at most, ever.
 */
import type { PapersRepo } from '../db/papers-repo'
import type { ModelBackend } from '../engine/model-backend'
import type { PastQuestion, QuestionPart } from '../../core/papers/types'
import { parseParts } from '../../core/papers/split'
import { hasFigure, questionCrop, type LineBox } from '../../core/pipeline/retype-check'
import retypePrompt from '../engine/prompts/retype-question.md?raw'
import { tMain } from '../language/i18n'

export const RETYPE_MODEL = 'haiku'
/** A question's text is a page or two at most; anything longer is cut, never a whole file. */
const TEXT_MAX = 4000

export class Retyper {
  private readonly pending = new Map<number, Promise<PastQuestion>>()

  constructor(
    private readonly deps: {
      papers: PapersRepo
      backend: ModelBackend
      /** The path of a library file, or null when it is gone. */
      filePath(fileId: number): string | null
      /** The text lines of one PDF page with where they sit (PdfText.lines). */
      lines(file: string, page: number, signal?: AbortSignal): Promise<LineBox[]>
      model?: string
    }
  ) {}

  /** The question with its retype, figure flag and crop made (once; later calls just read). */
  ensure(questionId: number, signal?: AbortSignal): Promise<PastQuestion> {
    const running = this.pending.get(questionId)
    if (running) return running
    const job = this.make(questionId, signal).finally(() => this.pending.delete(questionId))
    this.pending.set(questionId, job)
    return job
  }

  private async make(id: number, signal?: AbortSignal): Promise<PastQuestion> {
    const { papers } = this.deps
    const q = papers.getPastQuestion(id)
    if (!q) throw new Error(tMain('main.engine.papers.question_gone'))
    if (q.retype !== null && q.crop !== null) return q
    // An older import already read its parts with the paper, so they need no second request.
    const retype = q.retype ?? (q.parts.length ? q.parts : await this.retype(q, signal))
    const lines = await this.pageLines(q, signal)
    const crop = lines ? questionCrop({ ...q, lines, next: this.next(q) }) : []
    papers.saveRetype(id, {
      retype,
      crop,
      hasFigure: hasFigure(q.text, crop, lines ?? new Map())
    })
    return papers.getPastQuestion(id)!
  }

  /** Parts from the model; an unreadable reply is stored as no parts, so it shows as a picture. */
  private async retype(q: PastQuestion, signal?: AbortSignal): Promise<QuestionPart[]> {
    let reply = ''
    await this.deps.backend.runTurn({
      systemPrompt: retypePrompt,
      job: { kind: 'paper-write', label: tMain('main.engine.papers.job_retype') },
      text: `Question text:\n${q.text.slice(0, TEXT_MAX)}`,
      images: [],
      resumeId: null,
      model: this.deps.model ?? RETYPE_MODEL,
      effort: 'low',
      toolless: true,
      signal,
      onText: (d) => {
        reply += d
      },
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    return parseParts(reply) ?? []
  }

  /** The lines of the question's pages, or null when its file is not a readable PDF. */
  private async pageLines(
    q: PastQuestion,
    signal?: AbortSignal
  ): Promise<Map<number, LineBox[]> | null> {
    const paper = this.deps.papers.getPastPaper(q.pastPaperId)
    const path = paper ? this.deps.filePath(paper.fileId) : null
    if (!path || !/\.pdf$/i.test(path)) return null
    try {
      const out = new Map<number, LineBox[]>()
      for (let page = q.pages[0]; page <= q.pages[1]; page++)
        out.set(page, await this.deps.lines(path, page, signal))
      return out
    } catch {
      return null
    }
  }

  /** The question after this one in its file, in page order. */
  private next(q: PastQuestion): { page: number; text: string; number: string } | null {
    const all = this.deps.papers
      .pastQuestions(q.pastPaperId)
      .sort((a, b) => a.pages[0] - b.pages[0] || a.id - b.id)
    const n = all[all.findIndex((x) => x.id === q.id) + 1]
    return n ? { page: n.pages[0], text: n.text, number: n.number } : null
  }
}
