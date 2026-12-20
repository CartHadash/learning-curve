import { isPattern, type MistakePattern } from '../../core/marks/mistakes'
import { randomUUID } from 'node:crypto'
import { transaction, type Db } from './connection'
import type {
  NewPastQuestion,
  Paper,
  PaperAttempt,
  PaperQuestion,
  PaperScope,
  PartMark,
  PartReading,
  PastPaper,
  PastQuestion,
  QuestionCrop,
  QuestionPart
} from '../../core/papers/types'
import { tMain } from '../language/i18n'

type Row = Record<string, unknown>
/** Photos of working per question, as in the app's own photo picker. */
const MAX_ATTEMPT_PHOTOS = 4
const now = (): string => new Date().toISOString()
const json = <T>(v: unknown, fallback: T): T =>
  typeof v === 'string' ? (JSON.parse(v) as T) : fallback

export type { NewPastQuestion }

const PAST_KINDS: readonly PastPaper['kind'][] = ['paper', 'bank', 'scheme', 'other']
/** Rows marked as a markscheme or not questions are kept (with their history) but not offered. */
const SHOWN = `kind IN ('paper', 'bank')`
export type NewPaper = Omit<Paper, 'id' | 'status' | 'error' | 'createdAt' | 'scope'> & {
  scope?: PaperScope
}
export type NewPaperQuestion = Omit<PaperQuestion, 'id' | 'paperId' | 'position'>

const toPastPaper = (r: Row): PastPaper => ({
  id: r.id as number,
  fileId: r.file_id as number,
  subject: r.subject as string,
  paper: r.paper as string,
  session: r.session as string,
  markschemeFileId: (r.markscheme_file_id as number | null) ?? null,
  kind: PAST_KINDS.includes(r.kind as PastPaper['kind']) ? (r.kind as PastPaper['kind']) : 'paper',
  status: r.status as PastPaper['status'],
  error: (r.error as string | null) ?? null,
  createdAt: r.created_at as string
})

const toPastQuestion = (r: Row): PastQuestion => ({
  id: r.id as number,
  pastPaperId: r.past_paper_id as number,
  number: r.number as string,
  pages: [r.page_from as number, r.page_to as number],
  topic: r.topic as string,
  commandTerms: json<string[]>(r.command_terms, []),
  marks: r.marks as number,
  text: r.text as string,
  parts: json(r.parts, []),
  schemeSource: (r.scheme_source as PastQuestion['schemeSource']) ?? null,
  needsCheck: r.needs_check === 1,
  doneAt: (r.done_at as string | null) ?? null,
  score: (r.score as number | null) ?? null,
  sourceKey: (r.source_key as string | null) ?? null,
  session: (r.session as string | null) ?? null,
  level: (r.level as PastQuestion['level']) ?? null,
  schemePages: json<[number, number] | null>(r.scheme_pages, null),
  useCount: (r.use_count as number | null) ?? 0,
  lastUsedAt: (r.last_used_at as string | null) ?? null,
  retype: json<QuestionPart[] | null>(r.retype, null),
  showAs: r.show_as === 'text' || r.show_as === 'picture' ? r.show_as : null,
  hasFigure: r.has_figure === 1,
  crop: json<QuestionCrop[] | null>(r.crop, null)
})

const toPaper = (r: Row): Paper => ({
  id: r.id as string,
  title: r.title as string,
  description: r.description as string,
  subject: r.subject as string,
  paper: r.paper as string,
  topics: json<string[]>(r.topics, []),
  minutes: r.minutes as number,
  calculator: r.calculator === 1,
  mix: r.mix as Paper['mix'],
  scope: ((r.scope as string | undefined) ?? 'full') as PaperScope,
  model: r.model as string,
  effort: r.effort as string,
  status: r.status as Paper['status'],
  error: (r.error as string | null) ?? null,
  createdAt: r.created_at as string
})

const toPaperQuestion = (r: Row): PaperQuestion => ({
  id: r.id as string,
  paperId: r.paper_id as string,
  position: r.position as number,
  topic: r.topic as string,
  parts: json(r.parts, []),
  pastQuestionId: (r.past_question_id as number | null) ?? null,
  source: (r.source as string | null) ?? null
})

const toAttempt = (r: Row): PaperAttempt => ({
  id: r.id as string,
  paperId: r.paper_id as string,
  mode: r.mode as PaperAttempt['mode'],
  startedAt: r.started_at as string,
  secondsUsed: r.seconds_used as number,
  answers: json(r.answers, {}),
  photos: json(r.photos, {}),
  draft: json<PartMark[] | null>(r.draft, null),
  confirmed: json<PartMark[] | null>(r.confirmed, null),
  selfMarks: json<Record<string, number>>(r.self_marks, {}),
  reading: json<PartReading[] | null>(r.reading, null),
  status: r.status as PaperAttempt['status'],
  error: (r.error as string | null) ?? null
})

/** Past papers and their questions, generated papers, and his attempts with their marks. */
export class PapersRepo {
  constructor(private readonly db: Db) {}

  /** Runs `fn` so that all of its writes are kept, or none are. */
  transaction<T>(fn: () => T): T {
    return transaction(this.db, fn)
  }

  // ---------- Past papers and the question bank ----------

  /**
   * Adds a past paper, or updates the details of one already added from the same file. An empty
   * name or session never overwrites a stored one; with `detailsGuessed` (the file pipeline guesses
   * the name from the file) the stored name, session and markscheme are kept as they are.
   */
  addPastPaper(p: {
    fileId: number
    subject: string
    paper: string
    session: string
    markschemeFileId?: number | null
    kind?: PastPaper['kind']
    /** The subject's id, when known (otherwise it is linked from the name later). */
    subjectId?: string | null
    detailsGuessed?: boolean
  }): PastPaper {
    const keep = p.detailsGuessed ? 1 : 0
    this.db
      .prepare(
        `INSERT INTO past_papers (file_id, subject, paper, session, markscheme_file_id, kind, subject_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(file_id) DO UPDATE SET subject = excluded.subject,
           paper = CASE WHEN ${keep} = 1 OR excluded.paper = '' THEN past_papers.paper ELSE excluded.paper END,
           session = CASE WHEN ${keep} = 1 OR excluded.session = '' THEN past_papers.session ELSE excluded.session END,
           markscheme_file_id = CASE WHEN ${keep} = 1
             THEN COALESCE(excluded.markscheme_file_id, past_papers.markscheme_file_id)
             ELSE excluded.markscheme_file_id END,
           kind = excluded.kind, subject_id = COALESCE(excluded.subject_id, past_papers.subject_id),
           status = 'pending', error = NULL`
      )
      .run(
        p.fileId,
        p.subject,
        p.paper,
        p.session,
        p.markschemeFileId ?? null,
        p.kind ?? 'paper',
        p.subjectId ?? null,
        now()
      )
    return toPastPaper(
      this.db.prepare('SELECT * FROM past_papers WHERE file_id = ?').get(p.fileId) as Row
    )
  }

  /** What a past paper's file is; a scheme or other file keeps its row and history, hidden. */
  setPastPaperKind(id: number, kind: PastPaper['kind']): void {
    this.db.prepare('UPDATE past_papers SET kind = ? WHERE id = ?').run(kind, id)
  }

  /** At startup: anything still "busy" was cut off by a quit, so it shows as failed with Retry. */
  failInterrupted(): void {
    const why = tMain('main.data.papers.interrupted_retry')
    this.db
      .prepare(`UPDATE papers SET status = 'failed', error = ? WHERE status = 'writing'`)
      .run(why)
    this.db
      .prepare(
        `UPDATE paper_attempts SET status = 'failed', error = ? WHERE status IN ('submitted', 'marking', 'reading')`
      )
      .run(why)
    this.db
      .prepare(`UPDATE past_papers SET status = 'failed', error = ? WHERE status = 'pending'`)
      .run(tMain('main.data.papers.interrupted_retry'))
  }

  getPastPaper(id: number): PastPaper | null {
    const r = this.db.prepare('SELECT * FROM past_papers WHERE id = ?').get(id) as Row | undefined
    return r ? toPastPaper(r) : null
  }

  listPastPapers(): PastPaper[] {
    return (
      this.db
        .prepare(
          `SELECT * FROM past_papers WHERE ${SHOWN} ORDER BY subject, created_at DESC, id DESC`
        )
        .all() as Row[]
    ).map(toPastPaper)
  }

  setPastPaperStatus(id: number, status: PastPaper['status'], error: string | null = null): void {
    this.db
      .prepare('UPDATE past_papers SET status = ?, error = ? WHERE id = ?')
      .run(status, error, id)
  }

  /** Removes a past paper and its questions (they go with it, ON DELETE CASCADE). */
  removePastPaper(id: number): void {
    // Papers made from its questions forget the link, which a reused id would otherwise take over.
    this.db
      .prepare(
        `UPDATE paper_questions SET past_question_id = NULL
         WHERE past_question_id IN (SELECT id FROM past_questions WHERE past_paper_id = ?)`
      )
      .run(id)
    this.db.prepare('DELETE FROM past_papers WHERE id = ?').run(id)
  }

  /** Stores a paper's questions. On a later import of the same paper, a question with the same
   * number is updated in place (same id, done mark kept), so generated papers that reused it
   * still point at it; questions no longer found are removed. */
  addPastQuestions(pastPaperId: number, questions: NewPastQuestion[]): void {
    const existing = new Map(this.pastQuestions(pastPaperId).map((q) => [q.number, q.id]))
    this.db.exec('BEGIN')
    try {
      const add = this.db.prepare(
        `INSERT INTO past_questions (past_paper_id, number, page_from, page_to, topic, command_terms,
           marks, text, parts, scheme_source, needs_check, source_key, session, level, scheme_pages)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      const update = this.db.prepare(
        `UPDATE past_questions SET page_from = ?, page_to = ?, topic = ?, command_terms = ?,
           marks = ?, text = ?, parts = ?, scheme_source = ?, needs_check = ?, source_key = ?,
           session = ?, level = ?, scheme_pages = ? WHERE id = ?`
      )
      const kept = new Set<number>()
      for (const q of questions) {
        const fields = [
          q.pages[0],
          q.pages[1],
          q.topic,
          JSON.stringify(q.commandTerms),
          q.marks,
          q.text,
          JSON.stringify(q.parts),
          q.schemeSource,
          q.needsCheck ? 1 : 0,
          q.sourceKey ?? null,
          q.session ?? null,
          q.level ?? null,
          q.schemePages ? JSON.stringify(q.schemePages) : null
        ] as const
        const id = existing.get(q.number)
        if (id !== undefined && !kept.has(id)) {
          update.run(...fields, id)
          kept.add(id)
        } else add.run(pastPaperId, q.number, ...fields)
      }
      // Papers made from a question that is gone forget it, since its id can be reused.
      const forget = this.db.prepare(
        'UPDATE paper_questions SET past_question_id = NULL WHERE past_question_id = ?'
      )
      for (const id of existing.values())
        if (!kept.has(id)) {
          forget.run(id)
          this.db.prepare('DELETE FROM past_questions WHERE id = ?').run(id)
        }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /**
   * Replaces a file's questions after a (re-)split, in one transaction. A new question takes over
   * an old row that matches it: the same pack key, else (for old rows without a key) the same
   * number and session, else the same number when exactly one old row and one new question have
   * it. The row keeps its id, `done_at`, `score`, `use_count` and `last_used_at`, so generated
   * papers that used it still point at it; it also keeps its topic, retyped parts and marks when
   * the split has none. Old rows with no match are removed unless they carry history (done,
   * scored, used, or on a generated paper): those stay as they are.
   */
  replaceBankQuestions(pastPaperId: number, qs: NewPastQuestion[]): void {
    const old = this.pastQuestions(pastPaperId)
    const claimed = new Set<number>()
    const free = (o: PastQuestion): boolean => !claimed.has(o.id)
    const keyless = (o: PastQuestion): boolean => !o.sourceKey
    const newPerNumber = new Map<string, number>()
    for (const q of qs) newPerNumber.set(q.number, (newPerNumber.get(q.number) ?? 0) + 1)
    const matchOf = (q: NewPastQuestion): PastQuestion | undefined => {
      if (q.sourceKey) {
        const byKey = old.find((o) => free(o) && o.sourceKey === q.sourceKey)
        if (byKey) return byKey
      }
      const bySession = old.find(
        (o) =>
          free(o) && keyless(o) && o.number === q.number && (o.session ?? '') === (q.session ?? '')
      )
      if (bySession) return bySession
      const byNumber = old.filter((o) => keyless(o) && o.number === q.number)
      return byNumber.length === 1 && newPerNumber.get(q.number) === 1 && free(byNumber[0])
        ? byNumber[0]
        : undefined
    }
    this.transaction(() => {
      const add = this.db.prepare(
        `INSERT INTO past_questions (past_paper_id, number, page_from, page_to, topic, command_terms,
           marks, text, parts, scheme_source, needs_check, source_key, session, level, scheme_pages)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      const update = this.db.prepare(
        `UPDATE past_questions SET number = ?, page_from = ?, page_to = ?, topic = ?,
           command_terms = ?, marks = ?, text = ?, parts = ?, scheme_source = ?, needs_check = ?,
           source_key = ?, session = ?, level = ?, scheme_pages = ? WHERE id = ?`
      )
      for (const q of qs) {
        const o = matchOf(q)
        // Retyped parts (and their marks and scheme) from an older import outlive a plain split.
        const keepParts = !!o && q.parts.length === 0 && o.parts.length > 0
        const fields = [
          q.number,
          q.pages[0],
          q.pages[1],
          q.topic || o?.topic || '',
          JSON.stringify(keepParts ? o.commandTerms : q.commandTerms),
          q.marks || o?.marks || 0,
          q.text,
          JSON.stringify(keepParts ? o.parts : q.parts),
          q.schemeSource ?? (keepParts ? o.schemeSource : null),
          q.needsCheck ? 1 : 0,
          q.sourceKey ?? null,
          q.session ?? null,
          q.level ?? null,
          q.schemePages ? JSON.stringify(q.schemePages) : null
        ] as const
        if (o) {
          update.run(...fields, o.id)
          claimed.add(o.id)
        } else add.run(pastPaperId, ...fields)
      }
      const used = this.db.prepare(
        'SELECT 1 FROM paper_questions WHERE past_question_id = ? LIMIT 1'
      )
      const drop = this.db.prepare('DELETE FROM past_questions WHERE id = ?')
      for (const o of old) {
        if (claimed.has(o.id)) continue
        const history = o.doneAt !== null || o.score !== null || o.useCount > 0 || !!used.get(o.id)
        if (!history) drop.run(o.id)
      }
    })
  }

  /** Writes topic codes the labeller gave (question id → code). */
  setQuestionTopics(topics: Map<number, string>): void {
    const set = this.db.prepare('UPDATE past_questions SET topic = ? WHERE id = ?')
    this.transaction(() => {
      for (const [id, topic] of topics) set.run(topic, id)
    })
  }

  pastQuestions(pastPaperId: number): PastQuestion[] {
    return (
      this.db
        .prepare(
          'SELECT * FROM past_questions WHERE past_paper_id = ? ORDER BY CAST(number AS INTEGER), number, id'
        )
        .all(pastPaperId) as Row[]
    ).map(toPastQuestion)
  }

  /** Every past question, in paper order (for the tracker). */
  allPastQuestions(): PastQuestion[] {
    return (
      this.db
        .prepare(
          `SELECT q.* FROM past_questions q JOIN past_papers p ON p.id = q.past_paper_id
           WHERE p.${SHOWN} ORDER BY q.past_paper_id, q.id`
        )
        .all() as Row[]
    ).map(toPastQuestion)
  }

  /** The folder he chose for the tracker file (null until chosen). */
  trackerFolder(): string | null {
    const r = this.db
      .prepare("SELECT value FROM settings WHERE key = 'papers_tracker_folder'")
      .get() as Row | undefined
    return r ? (r.value as string) : null
  }

  setTrackerFolder(folder: string): void {
    this.db
      .prepare(
        "INSERT INTO settings (key, value) VALUES ('papers_tracker_folder', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(folder)
  }

  getPastQuestion(id: number): PastQuestion | null {
    const r = this.db.prepare('SELECT * FROM past_questions WHERE id = ?').get(id) as
      Row | undefined
    return r ? toPastQuestion(r) : null
  }

  /** Past questions he hasn't done, for a subject (and topics, matched loosely by name). */
  unseenQuestions(subject: string, topics?: string[]): PastQuestion[] {
    const rows = (
      this.db
        .prepare(
          `SELECT q.* FROM past_questions q JOIN past_papers p ON p.id = q.past_paper_id
           WHERE p.subject = ? AND p.${SHOWN} AND q.done_at IS NULL
           ORDER BY q.id`
        )
        .all(subject) as Row[]
    ).map(toPastQuestion)
    if (!topics?.length) return rows
    const wanted = topics.map((t) => t.toLowerCase())
    return rows.filter((q) => wanted.some((t) => q.topic.toLowerCase().includes(t)))
  }

  /**
   * Questions for a paper or a lesson: a subject's paper and bank questions, least used first,
   * then those he has not done, then the one used longest ago (never used first), then a fixed
   * shuffle by id, so ties don't always favour the first file. When every question has been
   * used, repeats come back in the same order. Topics match exact codes; a question without a
   * level (from a past paper) suits either level. `subject` (the name) also finds rows whose
   * subject id was never filled in.
   */
  findQuestions(q: {
    subjectId: string
    subject?: string
    topics?: string[]
    marks?: [number, number]
    level?: 'SL' | 'HL'
    limit?: number
    excludeIds?: number[]
    /** Only these questions (to check that one belongs to the subject). */
    ids?: number[]
  }): PastQuestion[] {
    const where = [
      `p.${SHOWN}`,
      q.subject
        ? '(p.subject_id = ? OR (p.subject_id IS NULL AND p.subject = ?))'
        : 'p.subject_id = ?'
    ]
    const args: Array<string | number> = q.subject ? [q.subjectId, q.subject] : [q.subjectId]
    if (q.topics?.length) {
      where.push(`q.topic IN (${q.topics.map(() => '?').join(', ')})`)
      args.push(...q.topics)
    }
    if (q.marks) {
      where.push('q.marks BETWEEN ? AND ?')
      args.push(Math.min(...q.marks), Math.max(...q.marks))
    }
    if (q.level) {
      where.push('(q.level = ? OR q.level IS NULL)')
      args.push(q.level)
    }
    if (q.ids) {
      where.push(`q.id IN (${q.ids.map(() => '?').join(', ') || 'NULL'})`)
      args.push(...q.ids)
    }
    if (q.excludeIds?.length) {
      where.push(`q.id NOT IN (${q.excludeIds.map(() => '?').join(', ')})`)
      args.push(...q.excludeIds)
    }
    const limit = Math.max(1, Math.min(q.limit ?? 10, 100))
    return (
      this.db
        .prepare(
          `SELECT q.* FROM past_questions q JOIN past_papers p ON p.id = q.past_paper_id
           WHERE ${where.join(' AND ')}
           ORDER BY q.use_count, q.done_at IS NOT NULL, q.last_used_at IS NOT NULL, q.last_used_at,
             (q.id * 2654435761) % 4294967311, q.id
           LIMIT ?`
        )
        .all(...args, limit) as Row[]
    ).map(toPastQuestion)
  }

  /** Stores a question's retyped parts, whether it has a figure, and where its picture is cut. */
  saveRetype(
    id: number,
    r: { retype: QuestionPart[]; hasFigure: boolean; crop: QuestionCrop[] }
  ): void {
    this.db
      .prepare('UPDATE past_questions SET retype = ?, has_figure = ?, crop = ? WHERE id = ?')
      .run(JSON.stringify(r.retype), r.hasFigure ? 1 : 0, JSON.stringify(r.crop), id)
  }

  /** How he wants a question shown on papers; null goes back to the automatic choice. */
  setShowAs(id: number, showAs: PastQuestion['showAs']): void {
    this.db.prepare('UPDATE past_questions SET show_as = ? WHERE id = ?').run(showAs, id)
  }

  /** Counts one more use for each question a saved paper took, and when. */
  markUsed(ids: number[], at: string): void {
    const bump = this.db.prepare(
      'UPDATE past_questions SET use_count = use_count + 1, last_used_at = ? WHERE id = ?'
    )
    this.transaction(() => {
      for (const id of ids) bump.run(at, id)
    })
  }

  /**
   * Uses from his imported history: each new key adds one use (the date stays, since the history
   * has none). Keys seen before add nothing. Returns how many uses were added.
   */
  addHistoryUses(entries: Array<{ key: string; questionId: number }>, at: string): number {
    const remember = this.db.prepare(
      'INSERT OR IGNORE INTO history_imports (key, question_id, imported_at) VALUES (?, ?, ?)'
    )
    const bump = this.db.prepare('UPDATE past_questions SET use_count = use_count + 1 WHERE id = ?')
    let added = 0
    this.transaction(() => {
      for (const e of entries) {
        if (remember.run(e.key, e.questionId, at).changes === 0) continue
        bump.run(e.questionId)
        added++
      }
    })
    return added
  }

  markDone(questionId: number, score: number, at: string): void {
    this.db
      .prepare('UPDATE past_questions SET done_at = ?, score = ? WHERE id = ?')
      .run(at, score, questionId)
  }

  // ---------- Generated papers ----------

  createPaper(p: NewPaper): Paper {
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO papers (id, title, description, subject, paper, topics, minutes, calculator,
           mix, scope, model, effort, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'writing', ?)`
      )
      .run(
        id,
        p.title,
        p.description,
        p.subject,
        p.paper,
        JSON.stringify(p.topics),
        p.minutes,
        p.calculator ? 1 : 0,
        p.mix,
        p.scope ?? 'full',
        p.model,
        p.effort,
        now()
      )
    return this.getPaper(id)!
  }

  /** One of his past papers as printed, ready to sit or print and then mark like any paper. */
  paperFromPast(
    pastPaperId: number,
    o: { minutes: number; calculator: boolean; model: string; effort: string }
  ): Paper {
    const past = this.getPastPaper(pastPaperId)
    if (!past) throw new Error(tMain('main.data.papers.past_gone'))
    const questions = this.pastQuestions(pastPaperId)
    if (!questions.length) throw new Error(tMain('main.data.papers.past_no_questions'))
    const name = `${past.session} ${past.paper}`
    const paper = this.createPaper({
      title: name,
      description: tMain('main.data.papers.as_printed', { subject: past.subject, name }),
      subject: past.subject,
      paper: past.paper,
      topics: [...new Set(questions.map((q) => q.topic))].sort(),
      minutes: o.minutes,
      calculator: o.calculator,
      mix: 'past',
      model: o.model,
      effort: o.effort
    })
    for (const q of questions)
      this.addPaperQuestion(paper.id, {
        topic: q.topic,
        parts: q.parts,
        pastQuestionId: q.id,
        source: `${name}, question ${q.number}`
      })
    this.setPaperStatus(paper.id, 'ready')
    return this.getPaper(paper.id)!
  }

  getPaper(id: string): Paper | null {
    const r = this.db.prepare('SELECT * FROM papers WHERE id = ?').get(id) as Row | undefined
    return r ? toPaper(r) : null
  }

  listPapers(): Paper[] {
    return (this.db.prepare('SELECT * FROM papers ORDER BY created_at DESC').all() as Row[]).map(
      toPaper
    )
  }

  setPaperStatus(id: string, status: Paper['status'], error: string | null = null): void {
    this.db.prepare('UPDATE papers SET status = ?, error = ? WHERE id = ?').run(status, error, id)
  }

  addPaperQuestion(paperId: string, q: NewPaperQuestion): PaperQuestion {
    const id = randomUUID()
    const position =
      (((
        this.db
          .prepare('SELECT MAX(position) AS m FROM paper_questions WHERE paper_id = ?')
          .get(paperId) as Row
      ).m as number | null) ?? 0) + 1
    this.db
      .prepare(
        `INSERT INTO paper_questions (id, paper_id, position, topic, parts, past_question_id, source)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, paperId, position, q.topic, JSON.stringify(q.parts), q.pastQuestionId, q.source)
    return toPaperQuestion(
      this.db.prepare('SELECT * FROM paper_questions WHERE id = ?').get(id) as Row
    )
  }

  paperQuestions(paperId: string): PaperQuestion[] {
    return (
      this.db
        .prepare('SELECT * FROM paper_questions WHERE paper_id = ? ORDER BY position')
        .all(paperId) as Row[]
    ).map(toPaperQuestion)
  }

  /** The paper's total marks. */
  paperMarks(paperId: string): number {
    return this.paperQuestions(paperId).reduce(
      (n, q) => n + q.parts.reduce((m, p) => m + p.marks, 0),
      0
    )
  }

  // ---------- Attempts and marks ----------

  startAttempt(paperId: string, mode: PaperAttempt['mode']): PaperAttempt {
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO paper_attempts (id, paper_id, mode, started_at, status) VALUES (?, ?, ?, ?, 'sitting')`
      )
      .run(id, paperId, mode, now())
    return this.getAttempt(id)!
  }

  getAttempt(id: string): PaperAttempt | null {
    const r = this.db.prepare('SELECT * FROM paper_attempts WHERE id = ?').get(id) as
      Row | undefined
    return r ? toAttempt(r) : null
  }

  attemptsFor(paperId: string): PaperAttempt[] {
    return (
      this.db
        .prepare('SELECT * FROM paper_attempts WHERE paper_id = ? ORDER BY started_at DESC')
        .all(paperId) as Row[]
    ).map(toAttempt)
  }

  /** Adds photos of written working to questions of an attempt still being sat (at most 4 a
   * question, as when he attaches them himself). */
  addAttemptPhotos(id: string, byQuestion: Record<string, string[]>): void {
    const a = this.getAttempt(id)
    if (!a) throw new Error(tMain('main.data.papers.attempt_gone'))
    if (a.status !== 'sitting') throw new Error(tMain('main.data.papers.handed_in'))
    const questions = this.paperQuestions(a.paperId)
    const photos = { ...a.photos }
    for (const [questionId, paths] of Object.entries(byQuestion)) {
      const q = questions.find((x) => x.id === questionId)
      if (!q) throw new Error(tMain('main.data.papers.question_not_on_paper'))
      const next = [...(photos[questionId] ?? []), ...paths]
      if (next.length > MAX_ATTEMPT_PHOTOS)
        throw new Error(
          tMain('main.data.papers.too_many_photos', {
            position: q.position,
            have: (photos[questionId] ?? []).length,
            max: MAX_ATTEMPT_PHOTOS
          })
        )
      photos[questionId] = next
    }
    this.saveAttempt(id, { photos })
  }

  saveAttempt(
    id: string,
    a: Partial<Pick<PaperAttempt, 'answers' | 'photos' | 'secondsUsed'>>
  ): void {
    const cur = this.getAttempt(id)
    if (!cur) return
    this.db
      .prepare('UPDATE paper_attempts SET answers = ?, photos = ?, seconds_used = ? WHERE id = ?')
      .run(
        JSON.stringify(a.answers ?? cur.answers),
        JSON.stringify(a.photos ?? cur.photos),
        a.secondsUsed ?? cur.secondsUsed,
        id
      )
  }

  /** Marks he typed himself for a printed paper (while he is still adding his answers). */
  saveSelfMarks(id: string, marks: Record<string, number>): void {
    this.db
      .prepare('UPDATE paper_attempts SET self_marks = ? WHERE id = ?')
      .run(JSON.stringify(marks), id)
  }

  /** His photographed answers as read (or as he corrected them), with the attempt's status. */
  setReading(id: string, reading: PartReading[], status: PaperAttempt['status']): void {
    this.db
      .prepare('UPDATE paper_attempts SET reading = ?, status = ?, error = NULL WHERE id = ?')
      .run(JSON.stringify(reading), status, id)
  }

  /** Adds or replaces marks in the draft without changing the status (marked as he goes). */
  mergeDraft(id: string, marks: PartMark[]): void {
    const a = this.getAttempt(id)
    if (!a) return
    const key = (m: PartMark): string => `${m.questionId}:${m.label}`
    const next = new Map((a.draft ?? []).map((m) => [key(m), m]))
    for (const m of marks) next.set(key(m), m)
    this.db
      .prepare('UPDATE paper_attempts SET draft = ? WHERE id = ?')
      .run(JSON.stringify([...next.values()]), id)
  }

  /** Keeps what he changed in a reading (reported: he flagged it as a bad reading). */
  addReadingCorrections(
    subject: string,
    cs: Array<{ readAs: string; corrected: string }>,
    reported = false
  ): void {
    const add = this.db.prepare(
      'INSERT INTO reading_corrections (subject, read_as, corrected, reported, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    for (const c of cs) add.run(subject, c.readAs, c.corrected, reported ? 1 : 0, now())
  }

  /** His latest corrections to readings, this subject's first. */
  readingCorrections(subject: string, limit: number): Array<{ readAs: string; corrected: string }> {
    return (
      this.db
        .prepare(
          `SELECT read_as, corrected FROM reading_corrections
           ORDER BY (subject = ?) DESC, id DESC LIMIT ?`
        )
        .all(subject, limit) as Array<{ read_as: string; corrected: string }>
    ).map((r) => ({ readAs: r.read_as, corrected: r.corrected }))
  }

  setAttemptStatus(id: string, status: PaperAttempt['status'], error: string | null = null): void {
    this.db
      .prepare('UPDATE paper_attempts SET status = ?, error = ? WHERE id = ?')
      .run(status, error, id)
  }

  setMarks(id: string, which: 'draft' | 'confirmed', marks: PartMark[]): void {
    this.db
      .prepare(`UPDATE paper_attempts SET ${which} = ?, status = ? WHERE id = ?`)
      .run(JSON.stringify(marks), which, id)
  }

  /** Changes one part's mark in the draft (before he confirms). */
  editDraftMark(
    id: string,
    questionId: string,
    label: string,
    awarded: number,
    extra: { topicId?: string | null; pattern?: MistakePattern | null } = {}
  ): void {
    if (extra.pattern !== undefined && extra.pattern !== null && !isPattern(extra.pattern))
      throw new Error(tMain('main.data.papers.choose_pattern'))
    const a = this.getAttempt(id)
    if (!a?.draft) throw new Error(tMain('main.data.papers.no_draft'))
    const part = this.paperQuestions(a.paperId)
      .find((q) => q.id === questionId)
      ?.parts.find((p) => p.label === label)
    if (!part) throw new Error(tMain('main.data.papers.part_not_on_paper'))
    if (!Number.isInteger(awarded) || awarded < 0 || awarded > part.marks)
      throw new Error(tMain('main.data.papers.marks_range', { count: part.marks }))
    const draft = a.draft.map((m) =>
      m.questionId === questionId && m.label === label
        ? {
            ...m,
            awarded,
            ...('topicId' in extra ? { topicId: extra.topicId ?? null } : {}),
            ...('pattern' in extra ? { pattern: extra.pattern ?? null } : {})
          }
        : m
    )
    this.db
      .prepare('UPDATE paper_attempts SET draft = ? WHERE id = ?')
      .run(JSON.stringify(draft), id)
  }

  /** Confirmed marks per topic, in the paper's question order. */
  totalsByTopic(attemptId: string): Array<{ topic: string; awarded: number; marks: number }> {
    const a = this.getAttempt(attemptId)
    if (!a?.confirmed) return []
    const totals = new Map<string, { topic: string; awarded: number; marks: number }>()
    for (const q of this.paperQuestions(a.paperId)) {
      const t = totals.get(q.topic) ?? { topic: q.topic, awarded: 0, marks: 0 }
      for (const p of q.parts) {
        t.marks += p.marks
        t.awarded +=
          a.confirmed.find((m) => m.questionId === q.id && m.label === p.label)?.awarded ?? 0
      }
      totals.set(q.topic, t)
    }
    return [...totals.values()]
  }
}
