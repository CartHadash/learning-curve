/**
 * The file pipeline runner: takes each file he adds through its stages (read → pictures → kind →
 * split → label → done), one file at a time. The job row is written before each stage starts, so a quit
 * mid-way resumes at the stored stage. A stage that fails keeps its stage with the error, so a
 * retry (or the next start) runs it again.
 */
import { basename, dirname } from 'node:path'
import type { FileJobsRepo, FileJobPatch } from '../db/file-jobs-repo'
import type { PapersRepo } from '../db/papers-repo'
import type { LibraryRepo } from '../db/library-repo'
import type { SectionsRepo } from '../db/sections-repo'
import type { NewPastQuestion } from '../../core/papers/types'
import type { FileJob, FileKind } from '../../core/pipeline/types'
import { guessKind } from '../../core/pipeline/kind'
import { splitSections } from '../../core/pipeline/sections'
import { isImageFile, isSlidesFile } from '../../core/library/text-files'
import { pairSchemes } from '../../core/pipeline/pairing'
import { matchSchemePages, splitByRules, type RuleQuestion } from '../../core/pipeline/split-rules'
import {
  batchItems,
  estimate,
  SNIPPET_MAX,
  type LabelItem,
  type TopicRef
} from '../../core/pipeline/labels'
import { PaidNotAllowed, type Labeller } from './labeller'
import type { PictureReader } from './picture-reader'
import { tMain } from '../language/i18n'

export interface FilePipelineDeps {
  jobs: FileJobsRepo
  papers: PapersRepo
  library: LibraryRepo
  /** Sections of files that are not questions (notes, slides, photos). */
  sections: Pick<SectionsRepo, 'replace' | 'list' | 'setTopics'>
  sources: {
    addFileQueued(path: string): Promise<number>
    whenIndexed(fileId: number): Promise<void>
    /** Queues a file for reading (one cut off by a quit, or outside his library folders). */
    enqueue(fileId: number): void
  }
  subjects: {
    matchSubject(text: string): string | null
    topics(subjectId: string): TopicRef[]
    /** The subject's display name, kept on the past paper row. */
    name?(subjectId: string): string | null
  }
  labeller: Labeller
  /** Reads a picture-heavy file's pages from their pictures (picture slides); left out, skipped. */
  pictures?: Pick<PictureReader, 'read'>
  emit: (job: FileJob) => void
  now: () => string
  /** Labelling that needs more requests than this waits for his approval. */
  askAbove?: number
  /** How long a file's read may take before its stage fails (10 minutes; shorter in tests). */
  readTimeoutMs?: number
}

/** Stages that come after the split: a change of kind, subject or scheme re-splits from there. */
const AFTER_SPLIT = new Set(['label', 'waiting', 'done'])
/** Pages read for the kind guess: the first six and two from the middle. */
const SAMPLE_FIRST = 6
const READ_TIMEOUT_MS = 10 * 60 * 1000

/** A read that took too long: it fails the stage (unlike an unreadable markscheme). */
class ReadTimeout extends Error {}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const stem = (path: string): string => basename(path).replace(/\.[A-Za-z0-9]{1,5}$/, '')

export class FilePipeline {
  private chain: Promise<void> = Promise.resolve()
  /** Files waiting in the queue (or running), so one file is never queued twice. */
  private readonly queued = new Set<number>()
  /** Files added together, so a paper and its markscheme added at once find each other. */
  private readonly addedWith = new Map<number, number[]>()
  /** Files `add` just queued for reading, so their first read stage does not queue them twice. */
  private readonly justAdded = new Set<number>()
  /** Bumped by each of his changes, so a running stage sees a change made underneath it. */
  private readonly revs = new Map<number, number>()

  constructor(private readonly deps: FilePipelineDeps) {}

  /** Adds files to his library (read in the background) and starts their jobs. */
  async add(paths: string[]): Promise<FileJob[]> {
    const ids: number[] = []
    for (const path of paths) ids.push(await this.deps.sources.addFileQueued(path))
    const out: FileJob[] = []
    for (const id of ids) {
      this.addedWith.set(id, ids)
      this.justAdded.add(id)
      out.push(this.save(id, { stage: 'read', error: null, done: 0, total: 0, estimate: null }))
      this.queue(id)
    }
    return out
  }

  /** His choices on a file's row. A change after the split re-splits (history is kept). */
  set(
    fileId: number,
    patch: { kind?: FileKind; subjectId?: string; schemeFileId?: number | null }
  ): FileJob {
    const job = this.deps.jobs.get(fileId)
    if (!job) throw new Error(`No file job for file ${fileId}`)
    const next: FileJobPatch = { error: null, estimate: null }
    if (patch.kind !== undefined) {
      next.kind = patch.kind
      next.kindChosen = true
    }
    if (patch.subjectId !== undefined) next.subjectId = patch.subjectId
    if (patch.schemeFileId !== undefined) next.schemeFileId = patch.schemeFileId
    if (patch.kind !== undefined && patch.kind !== job.kind) {
      // A file that is no longer questions keeps its row and history, hidden; changing it back
      // shows them again.
      if (job.pastPaperId !== null) this.deps.papers.setPastPaperKind(job.pastPaperId, patch.kind)
      // Reading (and reading the pictures) carries on first; the new kind applies after it.
      if (job.stage !== 'read' && job.stage !== 'pictures') next.stage = 'kind'
    } else if (AFTER_SPLIT.has(job.stage) || job.stage === 'failed') next.stage = 'split'
    if (job.stage === 'failed') next.stage = 'read'
    this.revs.set(fileId, this.rev(fileId) + 1)
    const saved = this.save(fileId, next)
    this.queue(fileId)
    return saved
  }

  /** He allows the paid labelling step the job is waiting on. */
  approve(fileId: number): void {
    const job = this.deps.jobs.get(fileId)
    if (job?.stage !== 'waiting' || !job.estimate) return
    // The kept estimate marks the job as allowed, also across a restart.
    this.save(fileId, { stage: 'label', error: null })
    this.queue(fileId)
  }

  retry(fileId: number): void {
    const job = this.deps.jobs.get(fileId)
    if (!job) return
    this.save(fileId, { stage: job.stage === 'failed' ? 'read' : job.stage, error: null })
    this.queue(fileId)
  }

  /** On app start: runs every job that was cut off. */
  resume(): void {
    for (const j of this.deps.jobs.unfinished()) {
      if (j.error) this.save(j.fileId, { error: null })
      this.queue(j.fileId)
    }
  }

  progressOf(fileId: number): FileJob | null {
    return this.deps.jobs.get(fileId)
  }

  /** Resolves when the queue is empty (for tests and orderly quits). */
  async idle(): Promise<void> {
    let seen: Promise<void> | null = null
    while (seen !== this.chain) {
      seen = this.chain
      await seen
    }
  }

  private rev(fileId: number): number {
    return this.revs.get(fileId) ?? 0
  }

  /**
   * Waits until a file is read. A file not read yet (cut off by a quit, or outside his library
   * folders, so no pass reads it) is queued first; a read that takes too long fails.
   */
  private async whenRead(fileId: number): Promise<void> {
    const { library, sources } = this.deps
    const added = this.justAdded.delete(fileId)
    if (library.getFile(fileId)?.status === 'indexed') return
    if (!added) sources.enqueue(fileId)
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ReadTimeout(tMain('main.data.library.read_timeout'))),
        this.deps.readTimeoutMs ?? READ_TIMEOUT_MS
      )
    })
    try {
      await Promise.race([sources.whenIndexed(fileId), timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  private save(fileId: number, patch: FileJobPatch): FileJob {
    const job = this.deps.jobs.upsert(fileId, patch)
    this.deps.emit(job)
    return job
  }

  private queue(fileId: number): void {
    if (this.queued.has(fileId)) return
    this.queued.add(fileId)
    this.chain = this.chain.then(async () => {
      this.queued.delete(fileId)
      try {
        await this.run(fileId)
      } catch (e) {
        if (this.deps.jobs.get(fileId)) this.save(fileId, { error: message(e) })
      }
    })
  }

  /** Runs the job's stages until it is done, waits for him, or a stage fails. */
  private async run(fileId: number): Promise<void> {
    for (;;) {
      const job = this.deps.jobs.get(fileId)
      if (!job || job.error) return
      // A change he makes while a stage waits ends this run; the run queued by it carries on.
      const rev = this.rev(fileId)
      const changed = (): boolean => this.rev(fileId) !== rev
      switch (job.stage) {
        case 'read':
          try {
            await this.whenRead(fileId)
          } catch (e) {
            if (changed()) return
            this.save(fileId, { stage: 'failed', error: message(e) })
            return
          }
          if (changed()) return
          this.save(fileId, { stage: this.deps.pictures ? 'pictures' : 'kind' })
          break
        case 'pictures':
          if (!(await this.picturesStage(job, changed))) return
          break
        case 'kind':
          if (!this.kindStage(job)) return
          break
        case 'split':
          if (!(await this.splitStage(job, changed))) return
          break
        case 'label':
          if (!(await this.labelStage(job, changed))) return
          break
        default:
          return
      }
    }
  }

  private pagesOf(fileId: number): Array<{ page: number; text: string }> {
    const n = this.deps.library.getFile(fileId)?.pages ?? 0
    return this.deps.library.readPages(
      fileId,
      Array.from({ length: n }, (_, i) => i + 1)
    )
  }

  /** Files this one may pair with: those added with it and read files in its folder. */
  private neighbours(fileId: number, path: string): Map<string, number> {
    const out = new Map<string, number>()
    const folder = dirname(path)
    for (const f of this.deps.library.listFiles())
      if (
        f.id !== fileId &&
        (this.addedWith.get(fileId)?.includes(f.id) ||
          (f.status === 'indexed' && dirname(f.path) === folder))
      )
        out.set(f.path, f.id)
    return out
  }

  /**
   * Picture slides: a picture-heavy PDF's pages read from their pictures before anything uses its
   * text, so the kind, the sections and their topics see it. Never fails the job: a page that
   * could not be read keeps its text. False when a change he made ended this run.
   */
  private async picturesStage(job: FileJob, changed: () => boolean): Promise<boolean> {
    const { pictures } = this.deps
    if (pictures) {
      let finished = true
      try {
        finished = await pictures.read(
          job.fileId,
          ({ done, total }) => this.save(job.fileId, { done, total }),
          changed
        )
      } catch (e) {
        // The helper could not read the file again: its text from the first read is kept.
        console.warn('[pipeline] pictures not read:', message(e))
      }
      if (!finished || changed()) return false
    }
    this.save(job.fileId, { stage: 'kind', done: 0, total: 0 })
    return true
  }

  /** Kind, subject and pairing. False when the job stops here (a scheme, or no subject). */
  private kindStage(job: FileJob): boolean {
    const { library, jobs, subjects } = this.deps
    const file = library.getFile(job.fileId)
    if (!file) throw new Error(`File ${job.fileId} is not in the library`)
    const pages = file.pages ?? 0
    const sampleNos = [
      ...Array.from({ length: Math.min(SAMPLE_FIRST, pages) }, (_, i) => i + 1),
      Math.floor(pages / 2),
      Math.floor(pages / 2) + 1
    ].filter((n, i, all) => n >= 1 && n <= pages && all.indexOf(n) === i)
    const sample = library.readPages(job.fileId, sampleNos).map((p) => p.text)
    const kind = job.kindChosen ? job.kind : guessKind({ name: file.name, pages, sample }).kind
    const subjectId =
      job.subjectId ?? subjects.matchSubject(file.name) ?? subjects.matchSubject(sample[0] ?? '')

    const near = this.neighbours(job.fileId, file.path)
    const pairs = pairSchemes([file.path, ...near.keys()].map((p) => basename(p)))
    const idByName = new Map([...near].map(([p, id]) => [basename(p), id]))

    if (kind === 'scheme') {
      const pair = pairs.find((p) => p.scheme === file.name)
      const paperId = pair ? idByName.get(pair.paper) : undefined
      const paperJob = paperId !== undefined ? jobs.get(paperId) : null
      if (!paperJob || paperId === undefined) {
        this.save(job.fileId, { kind, subjectId, stage: 'waiting', error: 'no-paper' })
        return false
      }
      // The scheme joins its paper's job; a paper already split is split again to use it.
      const again = AFTER_SPLIT.has(paperJob.stage) && paperJob.stage !== 'waiting'
      this.save(paperId, { schemeFileId: job.fileId, ...(again ? { stage: 'split' } : {}) })
      // A file he turned into a scheme keeps its job, so its hidden row can be changed back.
      if (job.pastPaperId === null) jobs.remove(job.fileId)
      else this.save(job.fileId, { kind, subjectId, stage: 'done', error: null })
      if (again) this.queue(paperId)
      return false
    }

    let schemeFileId = job.schemeFileId
    if (schemeFileId === null && kind !== 'other') {
      const pair = pairs.find((p) => p.paper === file.name)
      const id = pair ? idByName.get(pair.scheme) : undefined
      if (id !== undefined) {
        schemeFileId = id
        // A scheme waiting for its paper has found it.
        if (jobs.get(id)?.kind === 'scheme') jobs.remove(id)
      }
    }
    if (!subjectId && kind !== 'other') {
      this.save(job.fileId, { kind, schemeFileId, stage: 'kind', error: 'no-subject' })
      return false
    }
    this.save(job.fileId, { kind, subjectId, schemeFileId, stage: 'split', error: null })
    return true
  }

  /** False when a change he made during the wait for the markscheme ended this run. */
  private async splitStage(job: FileJob, changed: () => boolean): Promise<boolean> {
    const { papers, library } = this.deps
    const pages = this.pagesOf(job.fileId)
    this.save(job.fileId, { done: 0, total: pages.length })
    if (job.kind === 'other') {
      // Notes, slides and photos: sections a lesson can use, labelled next.
      const path = library.getFile(job.fileId)?.path ?? ''
      this.deps.sections.replace(
        job.fileId,
        job.subjectId,
        splitSections({
          pages,
          outline: library.getOutline(job.fileId).outline,
          units: isSlidesFile(path) || isImageFile(path)
        })
      )
      this.save(job.fileId, { stage: 'label', done: pages.length, unlabelled: 0, estimate: null })
      return true
    }
    // A file that is questions (or a scheme) has no sections, also after a change of kind.
    this.deps.sections.replace(job.fileId, job.subjectId, [])
    if (job.kind === 'scheme') {
      this.save(job.fileId, { stage: 'done', done: pages.length })
      return true
    }
    const { questions, unsplit } = splitByRules(pages)
    let ranges: Array<[number, number] | null> = questions.map(() => null)
    if (job.schemeFileId !== null) {
      try {
        await this.whenRead(job.schemeFileId)
        ranges = matchSchemePages(questions, this.pagesOf(job.schemeFileId))
      } catch (e) {
        // An unreadable scheme leaves the questions without scheme pages; a stuck one fails the
        // stage, so Retry reads it again.
        if (e instanceof ReadTimeout && !changed()) throw e
      }
      if (changed()) return false
    }
    const file = library.getFile(job.fileId)
    const subjectId = job.subjectId ?? ''
    const past = papers.addPastPaper({
      fileId: job.fileId,
      subject: this.deps.subjects.name?.(subjectId) ?? subjectId,
      subjectId: job.subjectId,
      paper: stem(file?.path ?? ''),
      session: '',
      markschemeFileId: job.schemeFileId,
      kind: job.kind,
      // The name is a guess from the file: an older import's own details are kept.
      detailsGuessed: true
    })
    papers.replaceBankQuestions(
      past.id,
      questions.map((q, i) => toNew(q, ranges[i]))
    )
    papers.setPastPaperStatus(past.id, 'done')
    this.save(job.fileId, {
      stage: 'label',
      pastPaperId: past.id,
      unsplitPages: unsplit,
      done: pages.length,
      unlabelled: 0,
      estimate: null
    })
    return true
  }

  /** False when the job stops to wait for his approval, or a change he made ended this run. */
  private async labelStage(job: FileJob, changed: () => boolean): Promise<boolean> {
    const { papers } = this.deps
    if (job.kind === 'other') return this.labelSections(job, changed)
    if (job.pastPaperId === null) {
      this.save(job.fileId, { stage: 'split' })
      return true
    }
    const topics = this.deps.subjects.topics(job.subjectId ?? '')
    const all = papers.pastQuestions(job.pastPaperId)
    const todo = all.filter((q) => q.topic === '')
    if (!topics.length || !todo.length) {
      this.save(job.fileId, { stage: 'done', unlabelled: todo.length })
      return false
    }
    // The pack's own topic line groups questions, so one item stands for a whole group.
    const hints = new Map(
      splitByRules(this.pagesOf(job.fileId)).questions.map((q) => [qKey(q), q.topicHint])
    )
    const groups = new Map<string, number[]>()
    const items: LabelItem[] = []
    for (const q of todo) {
      const hint = hints.get(qKey(q)) ?? null
      if (hint) {
        const ids = groups.get(hint)
        if (ids) ids.push(q.id)
        else {
          groups.set(hint, [q.id])
          items.push({ id: `g${groups.size}`, snippet: `${hint}. ${q.text}`.slice(0, SNIPPET_MAX) })
        }
      } else items.push({ id: `q${q.id}`, snippet: q.text.slice(0, SNIPPET_MAX) })
    }
    const groupIds = [...groups.values()]
    const questionsOf = (itemId: string): number[] =>
      itemId.startsWith('g')
        ? (groupIds[Number(itemId.slice(1)) - 1] ?? [])
        : [Number(itemId.slice(1))]

    const finished = await this.label(job, changed, {
      items,
      topics,
      total: todo.length,
      count: (itemId) => questionsOf(itemId).length,
      apply: (labels) => {
        const codes = new Map<number, string>()
        for (const [itemId, code] of labels)
          for (const id of questionsOf(itemId)) codes.set(id, code)
        // Topics already given are kept (a re-split keeps them); a change made meanwhile wins.
        papers.setQuestionTopics(codes)
      }
    })
    if (!finished) return false
    const left = papers.pastQuestions(job.pastPaperId).filter((q) => q.topic === '').length
    this.save(job.fileId, { stage: 'done', unlabelled: left })
    return false
  }

  /** Topics for a file's sections; sections with no text, or a file with no subject, keep none. */
  private async labelSections(job: FileJob, changed: () => boolean): Promise<boolean> {
    const { sections } = this.deps
    const topics = this.deps.subjects.topics(job.subjectId ?? '')
    const todo = sections.list(job.fileId).filter((s) => s.topic === '')
    const items: LabelItem[] = []
    for (const s of todo) {
      const text = this.deps.library
        .readPages(
          job.fileId,
          [s.from, s.from + 1].filter((p) => p <= s.to)
        )
        .map((p) => p.text.replace(/^\s*\d+ \| ?/gm, ''))
        .join('\n')
      const snippet = `${s.title}. ${text}`.replace(/\s+/g, ' ').trim().slice(0, SNIPPET_MAX)
      if (text.trim()) items.push({ id: `s${s.id}`, snippet })
    }
    if (topics.length && items.length) {
      const finished = await this.label(job, changed, {
        items,
        topics,
        total: items.length,
        count: () => 1,
        apply: (labels) =>
          sections.setTopics(
            new Map([...labels].map(([itemId, code]) => [Number(itemId.slice(1)), code]))
          )
      })
      if (!finished) return false
    }
    const left = sections.list(job.fileId).filter((s) => s.topic === '').length
    this.save(job.fileId, { stage: 'done', unlabelled: left })
    return false
  }

  /**
   * Sends items to the labeller in batches. False when the job waits for his approval or a change
   * he made ended this run; true when every batch is through.
   */
  private async label(
    job: FileJob,
    changed: () => boolean,
    w: {
      items: LabelItem[]
      topics: TopicRef[]
      total: number
      count: (itemId: string) => number
      apply: (labels: Map<string, string>) => void
    }
  ): Promise<boolean> {
    const { labeller } = this.deps
    const est = estimate(w.items)
    // The paid model may run when he allowed it (a kept estimate) or the file is small; a free
    // labeller (Apple's on-device model) goes ahead either way and asks only if it has to fall back.
    const paidAllowed = job.estimate !== null || est.requests <= (this.deps.askAbove ?? 3)
    const wait = (done: number): false => {
      this.save(job.fileId, { stage: 'waiting', estimate: est, done, total: w.total })
      return false
    }
    if (!paidAllowed && !(await labeller.free?.())) return wait(0)
    let done = 0
    this.save(job.fileId, { done, total: w.total })
    for (const batch of batchItems(w.items)) {
      let found
      try {
        found = await labeller.label(batch, w.topics, undefined, paidAllowed)
      } catch (e) {
        if (e instanceof PaidNotAllowed) return wait(done)
        throw e
      }
      w.apply(found.labels)
      if (changed()) return false
      done += batch.reduce((n, i) => n + w.count(i.id), 0)
      this.save(job.fileId, { done, labelledBy: found.by })
    }
    return true
  }
}

/** How a stored question and a split question are matched (the same rule as the re-split). */
const qKey = (q: { sourceKey: string | null; number: string; session: string | null }): string =>
  q.sourceKey ? `k:${q.sourceKey}` : `n:${q.number}|${q.session ?? ''}`

function toNew(q: RuleQuestion, schemePages: [number, number] | null): NewPastQuestion {
  return {
    number: q.number,
    pages: q.pages,
    topic: '',
    commandTerms: [],
    marks: q.marks ?? 0,
    text: q.text,
    parts: [],
    schemeSource: schemePages ? 'file' : null,
    needsCheck: !q.sure,
    sourceKey: q.sourceKey,
    session: q.session,
    level: q.level,
    schemePages
  }
}
