/**
 * Splits one of his past papers (a library file, plus its markscheme file if he has one) into
 * questions for the bank: toolless Haiku calls on the file's stored text, a part at a time.
 * A failed import keeps the questions from any earlier import of the same paper.
 */
import type { NewPastQuestion, PapersRepo } from '../db/papers-repo'
import type { ModelBackend } from './model-backend'
import { failureText } from './model-backend'
import { fileParts } from '../../core/graph/file-text'
import { parseSplit } from '../../core/papers/split'
import type { PastPaper } from '../../core/papers/types'
import splitPrompt from './prompts/split-paper.md?raw'
import { tMain } from '../language/i18n'

export const SPLIT_MODEL = 'haiku'
/** Room left in each part for the markscheme's text. */
const SCHEME_CHARS = 24_000

/** The first and last page a part of a file covers, from its "[Page n]" markers. */
function pageSpan(part: string): [number, number] {
  const ns = [...part.matchAll(/^\[Page (\d+)\]$/gm)].map((m) => Number(m[1]))
  return [ns[0] ?? 1, ns.at(-1) ?? 1]
}

/**
 * The markscheme pages that go with a part of the paper. Schemes follow the paper's order, so
 * the same share of the scheme is taken, one page wider each side for questions that straddle.
 */
function schemeFor(
  span: [number, number],
  paperPages: number,
  scheme: Array<{ page: number; text: string }>
): string {
  const m = scheme.length
  const from = Math.floor(((span[0] - 1) / paperPages) * m)
  const to = Math.ceil((span[1] / paperPages) * m)
  const wide = scheme.slice(Math.max(0, from - 1), Math.min(m, to + 1))
  const size = wide.reduce((n, p) => n + p.text.length + 12, 0)
  // The extra page each side only goes in when it fits; the matching share always comes first.
  const slice = size <= SCHEME_CHARS ? wide : scheme.slice(from, to)
  return fileParts(slice, SCHEME_CHARS, 1).parts[0] ?? ''
}

/** Two readings of one question from neighbouring parts: keep the fuller, cover both, flag it. */
function mergeReadings(a: NewPastQuestion, b: NewPastQuestion): NewPastQuestion {
  const score = (q: NewPastQuestion): number =>
    q.text.length + q.parts.reduce((n, p) => n + p.prompt.length + p.scheme.length * 20, 0)
  const keep = score(b) > score(a) ? b : a
  return {
    ...keep,
    pages: [Math.min(a.pages[0], b.pages[0]), Math.max(a.pages[1], b.pages[1])],
    needsCheck: true
  }
}

/** A failure already said as a plain sentence of our own. */
class PlainError extends Error {}

/** Why a read failed, as one short plain sentence (never the raw wrapper around Claude's error). */
function readFailure(e: unknown): string {
  if (e instanceof PlainError) return e.message
  const { code, text } = failureText(e)
  if (code === 'stopped') return tMain('main.engine.papers.read_stopped')
  if (code === 'other') return tMain('main.engine.papers.read_failed')
  return text
}

interface LibraryFiles {
  getFile(fileId: number): { name: string; status: string; pages: number | null } | null
  readPages(fileId: number, pages: number[]): Array<{ page: number; text: string }>
}

export class PaperImporter {
  private readonly systemPrompt: string

  constructor(
    private readonly deps: {
      papers: PapersRepo
      library: LibraryFiles
      backend: ModelBackend
      emit: (p: PastPaper) => void
      systemPrompt?: string
    }
  ) {
    this.systemPrompt = deps.systemPrompt ?? splitPrompt
  }

  /** Progress of the paper being read now: the part it is on, out of how many. */
  private readonly progress = new Map<number, { part: number; of: number }>()
  /** Papers are read one after another, never two at once. */
  private queue: Promise<unknown> = Promise.resolve()

  progressOf(id: number): { part: number; of: number } | null {
    return this.progress.get(id) ?? null
  }

  /** A library file's name, checking it has been read into text. */
  private indexed(fileId: number): { name: string; pages: number } {
    const f = this.deps.library.getFile(fileId)
    if (!f) throw new PlainError(tMain('main.engine.files.gone'))
    if (f.status !== 'indexed' || !f.pages)
      throw new PlainError(tMain('main.engine.files.not_read', { name: f.name }))
    return { name: f.name, pages: f.pages }
  }

  private text(fileId: number): {
    name: string
    pages: Array<{ page: number; text: string }>
    count: number
  } {
    const f = this.indexed(fileId)
    const pages = this.deps.library.readPages(
      fileId,
      Array.from({ length: f.pages }, (_, i) => i + 1)
    )
    return { name: f.name, pages, count: f.pages }
  }

  /** Adds (or resets) the paper's row as waiting to be read; `read` then reads it. */
  begin(
    fileId: number,
    meta: { subject: string; paper: string; session: string },
    markschemeFileId?: number
  ): PastPaper {
    this.indexed(fileId)
    if (markschemeFileId) this.indexed(markschemeFileId)
    const record = this.deps.papers.addPastPaper({
      fileId,
      ...meta,
      markschemeFileId: markschemeFileId ?? null
    })
    this.deps.emit(record)
    return record
  }

  async importPaper(
    fileId: number,
    meta: { subject: string; paper: string; session: string },
    markschemeFileId?: number
  ): Promise<PastPaper> {
    const id = this.begin(fileId, meta, markschemeFileId).id
    return (await this.read(id)) ?? this.deps.papers.getPastPaper(id)!
  }

  /** Reads a stored past paper (again, for Retry) once the papers before it are read. */
  read(id: number): Promise<PastPaper | null> {
    const { papers } = this.deps
    if (papers.getPastPaper(id)?.status !== 'pending') {
      papers.setPastPaperStatus(id, 'pending')
      this.deps.emit(papers.getPastPaper(id)!)
    }
    const run = this.queue.then(() => this.readNow(id))
    this.queue = run.catch(() => undefined)
    return run
  }

  private async readNow(id: number): Promise<PastPaper | null> {
    const { papers, backend } = this.deps
    const record = papers.getPastPaper(id)
    // Removed while it waited, or already read again by an earlier Retry.
    if (!record || record.status !== 'pending') return record
    const meta = { subject: record.subject, paper: record.paper, session: record.session }
    const markschemeFileId = record.markschemeFileId ?? undefined
    try {
      const paper = this.text(record.fileId)
      const scheme = markschemeFileId ? this.text(markschemeFileId) : null
      const found = new Map<string, NewPastQuestion>()
      const { parts } = fileParts(paper.pages)
      for (const [i, part] of parts.entries()) {
        this.progress.set(id, { part: i + 1, of: parts.length })
        this.deps.emit(record)
        const schemeText = scheme
          ? `\n\nMarkscheme (${scheme.name}), the pages for this part:\n${schemeFor(pageSpan(part), paper.count, scheme.pages)}`
          : ''
        let reply = ''
        await backend.runTurn({
          systemPrompt: this.systemPrompt,
          job: { kind: 'paper-import', label: tMain('main.engine.papers.job_import') },
          text: `Paper: ${meta.subject}, ${meta.paper}, ${meta.session} (${paper.name})\n\n${part}${schemeText}`,
          images: [],
          resumeId: null,
          model: SPLIT_MODEL,
          effort: 'low',
          toolless: true,
          onText: (d) => {
            reply += d
          },
          onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
        })
        const parsed = parseSplit(reply, paper.count)
        if (!parsed.ok) throw new Error(parsed.error)
        // A question running across two parts appears in both readings.
        for (const q of parsed.value) {
          const seen = found.get(q.number)
          found.set(q.number, seen ? mergeReadings(seen, q) : q)
        }
      }
      if (!found.size) throw new PlainError(tMain('main.engine.papers.no_questions'))
      papers.addPastQuestions(
        record.id,
        [...found.values()].map((q) => ({
          ...q,
          schemeSource: scheme && q.parts.some((p) => p.scheme.length) ? 'file' : null
        }))
      )
      papers.setPastPaperStatus(record.id, 'done')
    } catch (e) {
      papers.setPastPaperStatus(record.id, 'failed', readFailure(e))
    } finally {
      this.progress.delete(id)
    }
    const done = papers.getPastPaper(record.id)!
    this.deps.emit(done)
    return done
  }
}
