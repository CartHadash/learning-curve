import { parseUsageState, type UsageState } from '../../core/usage/usage'
import type { CodeSpec } from '../../core/code/languages'
import type { ErrorCode } from '../../core/engine/errors'
import { isStoredVisualSkillId } from '../../core/engine/visual-skill'
import { DEFAULT_LESSON_SIZE, isLessonSize, type LessonSize } from '../../core/lesson/lesson-size'
import { randomUUID } from 'node:crypto'
import { parseLessonOptions, type LessonOptions } from '../../core/lesson/lesson-options'
import { basename } from 'node:path'
import { transaction, type Db } from './connection'
import type { Problem } from '../../core/practice/types'
import type {
  Answer,
  StyleTip,
  LessonSource,
  PageRef,
  Check,
  CheckKind,
  CheckRegrade,
  Message,
  MessageRole,
  Phase,
  PlanNode,
  ProbeSummary,
  Session,
  TurnState,
  Verdict,
  CheckPurpose,
  SideExchange,
  SideStatus,
  SideThread,
  Demo,
  LessonSheet
} from '../../core/types'
import { tMain } from '../language/i18n'
import {
  isProjectOffer,
  type DoneCard,
  type ProjectOffer,
  type Scope
} from '../../core/project/project'
import { makeI18n, type Language } from '../../shared/i18n'
import type { ModelId } from '../../core/lesson/lesson-options'

type Row = Record<string, unknown>

/** Fields the caller supplies when posing a check; the repo fills in id and createdAt. */
export type NewCheck = Omit<
  Check,
  'id' | 'createdAt' | 'answer' | 'verdict' | 'answeredAt' | 'regrade'
>

export type SessionPatch = Partial<
  Pick<
    Session,
    | 'title'
    | 'phase'
    | 'sdkSessionId'
    | 'probe'
    | 'plan'
    | 'currentNodeId'
    | 'model'
    | 'effort'
    | 'shortTitle'
    | 'persona'
    | 'styleTip'
    | 'codeLanguage'
    | 'notes'
    | 'notesSeq'
    | 'contextTokens'
    | 'contextBase'
    | 'contextWindow'
  >
>

const SIZE_KEY = 'lesson.size'
const USAGE_KEY = 'plan.usage'
const DEFAULTS_KEY = 'lesson_defaults'
const NEXT_KEY = 'lesson_next:'
/** 'off' once he chose "Don't ask again" for the programming suggestion (v0.3.0). */
const SUGGEST_KEY = 'projects_suggest_code'
const now = (): string => new Date().toISOString()
const parse = <T>(v: unknown): T | null => (typeof v === 'string' ? (JSON.parse(v) as T) : null)
/** A JSON column that may hold something unreadable: read as missing rather than break the lesson. */
const parseOr = <T>(v: unknown): T | null => {
  try {
    return parse<T>(v)
  } catch {
    return null
  }
}
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)

/**
 * All reads and writes for teaching sessions: sessions, their messages, the checks posed in them,
 * and each session's turn state. JSON-shaped fields are stored as text and parsed here, so the
 * rest of the app only ever sees typed objects.
 */
export class SessionsRepo {
  constructor(private readonly db: Db) {}

  /** Sessions (lessons, practices, reviews; not setup) started from `fromIso` up to `toIso` (exclusive). */
  createdBetween(fromIso: string, toIso: string): Array<{ createdAt: string }> {
    return (
      this.db
        .prepare(
          "SELECT created_at FROM sessions WHERE created_at >= ? AND created_at < ? AND kind != 'setup'"
        )
        .all(fromIso, toIso) as Array<{ created_at: string }>
    ).map((r) => ({ createdAt: r.created_at }))
  }

  /**
   * When each answer was given, right or not, from `fromIso` up to `toIso` (exclusive), in
   * lessons, practices and reviews (not setup). What a day's pile on the start screen is made of.
   */
  answersBetween(fromIso: string, toIso: string): Array<{ createdAt: string }> {
    return (
      this.db
        .prepare(
          `SELECT c.answered_at FROM checks c JOIN sessions s ON s.id = c.session_id
           WHERE c.answered_at >= ? AND c.answered_at < ? AND s.kind != 'setup'`
        )
        .all(fromIso, toIso) as Array<{ answered_at: string }>
    ).map((r) => ({ createdAt: r.answered_at }))
  }

  createSession(
    goal: string,
    model: string,
    effort = 'high',
    kind: Session['kind'] = 'lesson',
    targets: number[] = [],
    opts: { review?: boolean; persona?: string; ownStart?: boolean; isProject?: boolean } = {}
  ): Session {
    const id = randomUUID()
    const t = now()
    this.db
      .prepare(
        `INSERT INTO sessions (id, title, goal, phase, model, effort, kind, targets, review, persona, own_start, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      // Practice has no probe or plan: it runs in the teaching phase from the start.
      .run(
        id,
        goal.trim(),
        goal.trim(),
        kind === 'practice' ? 'teaching' : 'probing',
        model,
        effort,
        kind,
        JSON.stringify(targets),
        opts.review ? 1 : 0,
        opts.persona ?? null,
        opts.ownStart ? 1 : 0,
        t,
        t
      )
    // Only a lesson can be a project: practice works on a copy instead.
    if (opts.isProject && kind === 'lesson') this.setIsProject(id, true)
    return this.getSession(id)!
  }

  /** Makes a lesson a project, or not. Only the learner's choice calls this, never the tutor. */
  setIsProject(id: string, isProject: boolean): void {
    this.db
      .prepare("UPDATE sessions SET is_project = ? WHERE id = ? AND kind = 'lesson'")
      .run(isProject ? 1 : 0, id)
  }

  /** Saves the latest version of the project's "done" card. */
  setDoneCard(id: string, card: DoneCard | null): void {
    this.db
      .prepare('UPDATE sessions SET done_card = ? WHERE id = ?')
      .run(card ? JSON.stringify(card) : null, id)
  }

  /** Saves a code project's scope (needed, later, skip). */
  setScope(id: string, scope: Scope | null): void {
    this.db
      .prepare('UPDATE sessions SET scope = ? WHERE id = ?')
      .run(scope ? JSON.stringify(scope) : null, id)
  }

  /**
   * Where the programming suggestion stands: made at most once per lesson. An offer that is waiting
   * keeps the id of the question that asks it, which only his answer can accept.
   */
  setProjectOffer(id: string, offer: ProjectOffer, checkId?: string): void {
    const value = offer === 'offered' && checkId ? `offered:${checkId}` : offer
    this.db.prepare('UPDATE sessions SET project_offer = ? WHERE id = ?').run(value, id)
  }

  /** Whether a lesson that teaches a programming language is offered a project (on until he says no). */
  suggestProjectsForCode(): boolean {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(SUGGEST_KEY) as
      { value: string } | undefined
    return r?.value !== 'off'
  }

  setSuggestProjectsForCode(on: boolean): void {
    if (on) this.db.prepare('DELETE FROM settings WHERE key = ?').run(SUGGEST_KEY)
    else
      this.db
        .prepare(
          "INSERT INTO settings (key, value) VALUES (?, 'off') ON CONFLICT(key) DO UPDATE SET value = excluded.value"
        )
        .run(SUGGEST_KEY)
  }

  /**
   * The first-run setup conversation: a session of kind 'setup' (no goal, a fixed title in the
   * language he chose) that reuses lesson storage but never shows up where lessons do.
   */
  createSetup(opts: { model: ModelId; language: Language }): Session {
    // The app's default effort (the one the start screen offers first), as for a review.
    const s = this.createSession('', opts.model, this.lessonDefaults().effort, 'setup')
    return this.updateSession(
      s.id,
      { title: makeI18n(opts.language).t('main.engine.setup.title') },
      { touch: false }
    )
  }

  /** The newest setup conversation, or null if he has never started one. */
  latestSetup(): Session | null {
    const r = this.db
      .prepare(
        "SELECT * FROM sessions WHERE kind = 'setup' ORDER BY updated_at DESC, rowid DESC LIMIT 1"
      )
      .get() as Row | undefined
    return r ? toSession(r) : null
  }

  /** The model and effort the start screen offers first: whatever he chose last time. */
  lessonDefaults(): LessonOptions {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(DEFAULTS_KEY) as
      { value: string } | undefined
    let stored: unknown
    try {
      stored = r ? JSON.parse(r.value) : undefined
    } catch {
      stored = undefined
    }
    return parseLessonOptions(stored)
  }

  /** How big the lesson's text is; Medium until he chooses. */
  lessonSize(): LessonSize {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(SIZE_KEY) as
      Row | undefined
    return isLessonSize(r?.value) ? r.value : DEFAULT_LESSON_SIZE
  }

  setLessonSize(size: LessonSize): LessonSize {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(SIZE_KEY, size)
    return size
  }

  /**
   * The two ways on that the tutor suggested when a lesson finished (fix round 2026-12-13), kept
   * in settings under the lesson's id; empty for lessons that finished before.
   */
  nextDirections(sessionId: string): string[] {
    const r = this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(NEXT_KEY + sessionId) as Row | undefined
    try {
      const v: unknown = typeof r?.value === 'string' ? JSON.parse(r.value) : []
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 2) : []
    } catch {
      return []
    }
  }

  setNextDirections(sessionId: string, next: string[]): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(NEXT_KEY + sessionId, JSON.stringify(next.slice(0, 2)))
  }

  getSheet(sessionId: string): LessonSheet | null {
    const r = this.db
      .prepare('SELECT markdown, created_at FROM lesson_sheets WHERE session_id = ?')
      .get(sessionId) as Row | undefined
    return r ? { markdown: r.markdown as string, createdAt: r.created_at as string } : null
  }

  /** Saves a lesson's summary sheet, replacing any earlier one. */
  saveSheet(sessionId: string, markdown: string): LessonSheet {
    const createdAt = now()
    this.db
      .prepare(
        `INSERT INTO lesson_sheets (session_id, markdown, created_at) VALUES (?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET markdown = excluded.markdown, created_at = excluded.created_at`
      )
      .run(sessionId, markdown, createdAt)
    return { markdown, createdAt }
  }

  /** The last plan usage the SDK reported for each limit, so the ring has it from the start. */
  planUsage(): UsageState | null {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(USAGE_KEY) as
      Row | undefined
    return typeof r?.value === 'string' ? parseUsageState(JSON.parse(r.value)) : null
  }

  setPlanUsage(u: UsageState): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(USAGE_KEY, JSON.stringify(u))
  }

  setLessonDefaults(o: LessonOptions): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(DEFAULTS_KEY, JSON.stringify(parseLessonOptions(o)))
  }

  getSession(id: string): Session | null {
    const r = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Row | undefined
    return r ? toSession(r) : null
  }

  listSessions(): Session[] {
    const rows = this.db
      .prepare("SELECT * FROM sessions WHERE kind != 'setup' ORDER BY updated_at DESC, rowid DESC")
      .all() as Row[]
    return rows.map(toSession)
  }

  /** The chats still in play: archived ones are left out of what Home, Today and Inbox offer. */
  listActiveSessions(): Session[] {
    return this.listSessions().filter((s) => !s.archivedAt)
  }

  /** Archives or unarchives a chat. Not lesson activity, so updated_at stays as it was. */
  setArchived(id: string, archived: boolean): Session {
    this.db
      .prepare('UPDATE sessions SET archived_at = ? WHERE id = ?')
      .run(archived ? new Date().toISOString() : null, id)
    const s = this.getSession(id)
    if (!s) throw new Error(tMain('main.data.sessions.chat_gone'))
    return s
  }

  /**
   * Deletes a chat and its whole history: messages, checks, notes, sheet and side threads go with
   * it (their foreign keys cascade). The graph ideas it taught stay; only their link back to this
   * chat is dropped (small fixes 2026-12-03).
   */
  deleteSession(id: string): void {
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM provenance WHERE kind = 'session' AND source_id = ?").run(id)
      this.db.prepare("DELETE FROM graph_runs WHERE kind = 'session' AND source_id = ?").run(id)
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM settings WHERE key = ?').run(NEXT_KEY + id)
    })
  }

  /** touch: false leaves updated_at alone, for changes that aren't lesson activity (its options). */
  updateSession(id: string, patch: SessionPatch, opts: { touch?: boolean } = {}): Session {
    const cols: Record<keyof SessionPatch, string> = {
      title: 'title',
      phase: 'phase',
      sdkSessionId: 'sdk_session_id',
      probe: 'probe',
      plan: 'plan',
      currentNodeId: 'current_node',
      model: 'model',
      effort: 'effort',
      shortTitle: 'short_title',
      persona: 'persona',
      styleTip: 'style_tip',
      codeLanguage: 'code_language',
      notes: 'notes',
      notesSeq: 'notes_seq',
      contextTokens: 'context_tokens',
      contextBase: 'context_base',
      contextWindow: 'context_window'
    }
    const sets: string[] = []
    const values: Array<string | number | null> = []
    for (const [key, col] of Object.entries(cols) as Array<[keyof SessionPatch, string]>) {
      if (!(key in patch)) continue
      const v = patch[key]
      sets.push(`${col} = ?`)
      values.push(
        v === null || v === undefined
          ? null
          : typeof v === 'string' || typeof v === 'number'
            ? v
            : JSON.stringify(v)
      )
    }
    if (opts.touch !== false) {
      sets.push('updated_at = ?')
      values.push(now())
    }
    if (!sets.length) return this.getSession(id)!
    this.db.prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE id = ?`).run(...values, id)
    return this.getSession(id)!
  }

  appendMessage(sessionId: string, role: MessageRole, markdown: string): Message {
    const id = randomUUID()
    const t = now()
    this.db.exec('BEGIN')
    try {
      const { next } = this.db
        .prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM messages WHERE session_id = ?')
        .get(sessionId) as { next: number }
      this.db
        .prepare(
          'INSERT INTO messages (id, session_id, seq, role, markdown, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(id, sessionId, next, role, markdown, t)
      this.db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(t, sessionId)
      this.db.exec('COMMIT')
      return { id, sessionId, seq: next, role, markdown, createdAt: t }
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** Replaces a message's text, e.g. when a streamed teacher message finishes. */
  updateMessage(id: string, markdown: string): void {
    this.db.prepare('UPDATE messages SET markdown = ? WHERE id = ?').run(markdown, id)
  }

  listMessages(sessionId: string): Message[] {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY seq')
      .all(sessionId) as Row[]
    return rows.map((r) => ({
      id: r.id as string,
      sessionId: r.session_id as string,
      seq: r.seq as number,
      role: r.role as MessageRole,
      markdown: r.markdown as string,
      createdAt: r.created_at as string
    }))
  }

  addCheck(c: NewCheck): Check {
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO checks (id, session_id, message_seq, kind, prompt, options, correct_index, expected_latex,
                             sig_figs, explanation, created_at, purpose, node_id, code_spec)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        c.sessionId,
        c.messageSeq,
        c.kind,
        c.prompt,
        c.options ? JSON.stringify(c.options) : null,
        // A question has no right answer, so its correct_index column holds 1 for "pick one".
        c.kind === 'question' ? (c.single ? 1 : null) : (c.correctIndex ?? null),
        c.expectedLatex ?? null,
        c.sigFigs ?? null,
        c.explanation ?? null,
        now(),
        c.purpose ?? null,
        c.nodeId ?? null,
        c.code ? JSON.stringify(c.code) : null
      )
    return this.getCheck(id)!
  }

  getCheck(id: string): Check | null {
    const r = this.db.prepare('SELECT * FROM checks WHERE id = ?').get(id) as Row | undefined
    return r ? toCheck(r) : null
  }

  listChecks(sessionId: string): Check[] {
    const rows = this.db
      .prepare('SELECT * FROM checks WHERE session_id = ? ORDER BY created_at, rowid')
      .all(sessionId) as Row[]
    return rows.map(toCheck)
  }

  /** The check waiting for his answer, if any. */
  pendingCheck(sessionId: string): Check | null {
    const r = this.db
      .prepare(
        'SELECT * FROM checks WHERE session_id = ? AND answered_at IS NULL ORDER BY rowid DESC LIMIT 1'
      )
      .get(sessionId) as Row | undefined
    return r ? toCheck(r) : null
  }

  answerCheck(checkId: string, answer: Answer, verdict: Verdict | null): void {
    this.db
      .prepare('UPDATE checks SET answer = ?, verdict = ?, answered_at = ? WHERE id = ?')
      .run(JSON.stringify(answer), verdict, now(), checkId)
  }

  /**
   * The tutor overrules the automatic mark of an answered check: the verdict changes, and the mark
   * before it and his one-sentence reason are kept for the check card.
   */
  regradeCheck(checkId: string, verdict: 'correct' | 'incorrect', reason: string): void {
    const before = this.getCheck(checkId)
    if (!before?.verdict) return
    const regrade: CheckRegrade = { from: before.verdict, reason, at: now() }
    this.db
      .prepare('UPDATE checks SET verdict = ?, regrade = ? WHERE id = ?')
      .run(verdict, JSON.stringify(regrade), checkId)
  }

  getTurnState(sessionId: string): TurnState {
    const r = this.db.prepare('SELECT * FROM turn_state WHERE session_id = ?').get(sessionId) as
      Row | undefined
    if (!r) return { sessionId, status: 'idle', pendingCheckId: null }
    const state: TurnState = {
      sessionId,
      status: r.status as TurnState['status'],
      pendingCheckId: str(r.pending_check_id)
    }
    const error = str(r.error)
    if (error) state.error = error
    const code = str(r.error_code)
    if (code) state.errorCode = code as ErrorCode
    return state
  }

  setTurnState(s: TurnState): void {
    this.db
      .prepare(
        `INSERT INTO turn_state (session_id, status, error, error_code, pending_check_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET status = excluded.status, error = excluded.error,
           error_code = excluded.error_code, pending_check_id = excluded.pending_check_id`
      )
      .run(s.sessionId, s.status, s.error ?? null, s.errorCode ?? null, s.pendingCheckId)
  }

  /** Remembers the input of the turn about to run, so Retry can re-run it exactly. */
  setLastInput(sessionId: string, input: TurnInput): void {
    if (!this.db.prepare('SELECT 1 FROM turn_state WHERE session_id = ?').get(sessionId))
      this.setTurnState({ sessionId, status: 'idle', pendingCheckId: null })
    this.db
      .prepare('UPDATE turn_state SET last_input = ? WHERE session_id = ?')
      .run(JSON.stringify(input), sessionId)
  }

  getLastInput(sessionId: string): TurnInput | null {
    const r = this.db
      .prepare('SELECT last_input FROM turn_state WHERE session_id = ?')
      .get(sessionId) as Row | undefined
    return r ? parse<TurnInput>(r.last_input) : null
  }

  /** The highest message number in a session (0 when empty). */
  lastSeq(sessionId: string): number {
    const r = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM messages WHERE session_id = ?')
      .get(sessionId) as { s: number }
    return r.s
  }

  /** Saves (or clears) where the lesson stood before the running turn. */
  setCheckpoint(sessionId: string, cp: Checkpoint | null): void {
    if (!this.db.prepare('SELECT 1 FROM turn_state WHERE session_id = ?').get(sessionId))
      this.setTurnState({ sessionId, status: 'idle', pendingCheckId: null })
    this.db
      .prepare('UPDATE turn_state SET checkpoint = ? WHERE session_id = ?')
      .run(cp ? JSON.stringify(cp) : null, sessionId)
  }

  getCheckpoint(sessionId: string): Checkpoint | null {
    const r = this.db
      .prepare('SELECT checkpoint FROM turn_state WHERE session_id = ?')
      .get(sessionId) as Row | undefined
    return r ? parse<Checkpoint>(r.checkpoint) : null
  }

  /** Puts a session back exactly as it was at the checkpoint: later messages and checks are removed. */
  rollbackTo(sessionId: string, cp: Checkpoint): void {
    this.db.exec('BEGIN')
    try {
      this.db
        .prepare('DELETE FROM checks WHERE session_id = ? AND message_seq > ?')
        .run(sessionId, cp.seq)
      this.db
        .prepare('DELETE FROM demos WHERE session_id = ? AND message_seq > ?')
        .run(sessionId, cp.seq)
      // A planned visual shown by the undone turn waits for its step again.
      this.db
        .prepare('UPDATE demos SET shown_seq = NULL WHERE session_id = ? AND shown_seq > ?')
        .run(sessionId, cp.seq)
      this.db
        .prepare('DELETE FROM page_refs WHERE session_id = ? AND message_seq > ?')
        .run(sessionId, cp.seq)
      this.db
        .prepare('DELETE FROM messages WHERE session_id = ? AND seq > ?')
        .run(sessionId, cp.seq)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    this.updateSession(sessionId, {
      phase: cp.phase,
      probe: cp.probe,
      plan: cp.plan,
      currentNodeId: cp.currentNodeId
    })
  }

  /** Sessions whose turn was still marked as running (e.g. the app was quit mid-turn). */
  runningSessionIds(): string[] {
    const rows = this.db
      .prepare("SELECT session_id FROM turn_state WHERE status = 'running'")
      .all() as Row[]
    return rows.map((r) => r.session_id as string)
  }

  // ---------- Demos ----------

  addSource(sessionId: string, fileId: number): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO session_sources (session_id, file_id, added_at) VALUES (?, ?, ?)'
      )
      .run(sessionId, fileId, new Date().toISOString())
  }

  /** For each library file, the lessons that used it, oldest first. */
  fileSessions(): Map<string, string[]> {
    const rows = this.db
      .prepare('SELECT file_id, session_id FROM session_sources ORDER BY added_at, session_id')
      .all() as Array<{ file_id: number; session_id: string }>
    const out = new Map<string, string[]>()
    for (const r of rows) {
      const key = String(r.file_id)
      out.set(key, [...(out.get(key) ?? []), r.session_id])
    }
    return out
  }

  removeSource(sessionId: string, fileId: number): void {
    this.db
      .prepare('DELETE FROM session_sources WHERE session_id = ? AND file_id = ?')
      .run(sessionId, fileId)
  }

  /** The lesson's attached files that are still in his library, in the order he added them. */
  listSources(sessionId: string): LessonSource[] {
    return (
      this.db
        .prepare(
          `SELECT f.id AS fileId, f.path AS path, f.pages AS pages, f.status AS status, f.error AS error
           FROM session_sources s JOIN library_files f ON f.id = s.file_id
           WHERE s.session_id = ? ORDER BY s.added_at, s.rowid`
        )
        .all(sessionId) as Row[]
    ).map((r) => ({
      fileId: r.fileId as number,
      path: r.path as string,
      name: basename(r.path as string),
      pages: (r.pages as number | null) ?? null,
      status: r.status as LessonSource['status'],
      ...(r.error ? { error: r.error as string } : {})
    }))
  }

  addPageRef(r: {
    sessionId: string
    messageSeq: number
    fileId: number
    page: number
    kind: PageRef['kind']
  }): PageRef | null {
    const res = this.db
      .prepare(
        'INSERT OR IGNORE INTO page_refs (session_id, message_seq, file_id, page, kind) VALUES (?, ?, ?, ?, ?)'
      )
      .run(r.sessionId, r.messageSeq, r.fileId, r.page, r.kind)
    if (!res.changes) return null
    return this.listPageRefs(r.sessionId).find((p) => p.id === Number(res.lastInsertRowid)) ?? null
  }

  listPageRefs(sessionId: string): PageRef[] {
    return (
      this.db
        .prepare(
          `SELECT r.*, f.path AS path FROM page_refs r LEFT JOIN library_files f ON f.id = r.file_id
           WHERE r.session_id = ? ORDER BY r.id`
        )
        .all(sessionId) as Row[]
    ).map((r) => ({
      id: r.id as number,
      sessionId: r.session_id as string,
      messageSeq: r.message_seq as number,
      fileId: r.file_id as number,
      name: r.path ? basename(r.path as string) : null,
      page: r.page as number,
      kind: r.kind as PageRef['kind']
    }))
  }

  /** One with a plan step waits there until `showDemo`; any other is shown where it was asked for. */
  addDemo(d: Omit<Demo, 'id' | 'shownSeq' | 'status' | 'error' | 'createdAt'>): Demo {
    const shownSeq = d.nodeId ? null : d.messageSeq
    const demo: Demo = { id: randomUUID(), ...d, shownSeq, status: 'pending', createdAt: now() }
    this.db
      .prepare(
        `INSERT INTO demos (id, session_id, message_seq, node_id, title, brief, skill, facts, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        demo.id,
        d.sessionId,
        d.messageSeq,
        d.nodeId ?? null,
        d.title,
        d.brief,
        d.skill ?? null,
        d.facts ? JSON.stringify(d.facts) : null,
        'pending',
        demo.createdAt
      )
    return demo
  }

  getDemo(id: string): Demo | null {
    const r = this.db.prepare('SELECT * FROM demos WHERE id = ?').get(id) as Row | undefined
    return r ? toDemo(r) : null
  }

  /** The demo's page, served only to its sandboxed frame. */
  getDemoHtml(id: string): string | null {
    const r = this.db.prepare('SELECT html FROM demos WHERE id = ?').get(id) as Row | undefined
    return r ? str(r.html) || null : null
  }

  listDemos(sessionId: string): Demo[] {
    const rows = this.db
      .prepare('SELECT * FROM demos WHERE session_id = ? ORDER BY created_at, rowid')
      .all(sessionId) as Row[]
    return rows.map(toDemo)
  }

  updateDemo(id: string, p: { status: Demo['status']; html?: string; error?: string }): void {
    this.db
      .prepare('UPDATE demos SET status = ?, html = COALESCE(?, html), error = ? WHERE id = ?')
      .run(p.status, p.html ?? null, p.error ?? null, id)
  }

  /** What he did inside a visual, as kept for the tutor (core/engine/visual-activity.ts). */
  getDemoAnswers(id: string): string | null {
    const r = this.db.prepare('SELECT answers FROM demos WHERE id = ?').get(id) as Row | undefined
    return r ? str(r.answers) : null
  }

  setDemoAnswers(id: string, json: string): void {
    this.db.prepare('UPDATE demos SET answers = ? WHERE id = ?').run(json, id)
  }

  /** The lesson's visuals he did something in, with what is kept about it. */
  listDemoAnswers(sessionId: string): Array<{ id: string; title: string; answers: string }> {
    return (
      this.db
        .prepare(
          'SELECT id, title, answers FROM demos WHERE session_id = ? AND answers IS NOT NULL ORDER BY created_at, rowid'
        )
        .all(sessionId) as Row[]
    ).map((r) => ({ id: r.id as string, title: r.title as string, answers: r.answers as string }))
  }

  /** Puts a planned visual under a message of the teacher's. */
  showDemo(id: string, seq: number): void {
    this.db.prepare('UPDATE demos SET shown_seq = ? WHERE id = ?').run(seq, id)
  }

  deleteDemos(ids: readonly string[]): void {
    const del = this.db.prepare('DELETE FROM demos WHERE id = ?')
    for (const id of ids) del.run(id)
  }

  /**
   * At launch: a demo still building was cut off when the app closed. A planned one he hasn't
   * seen yet just waits: the lesson's next turn puts it back in the queue.
   */
  failPendingDemos(): void {
    this.db
      .prepare(
        "UPDATE demos SET status = 'error', error = 'This visual was interrupted when Learning Curve closed.' WHERE status = 'pending' AND (node_id IS NULL OR shown_seq IS NOT NULL)"
      )
      .run()
  }

  // ---------- Side questions ----------

  createSideThread(sessionId: string, anchorSeq: number, quote: string): SideThread {
    const t: SideThread = {
      id: randomUUID(),
      sessionId,
      anchorSeq,
      quote,
      createdAt: now(),
      exchanges: []
    }
    this.db
      .prepare(
        'INSERT INTO side_threads (id, session_id, anchor_seq, quote, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(t.id, sessionId, anchorSeq, quote, t.createdAt)
    return t
  }

  getSideThread(id: string): SideThread | null {
    const r = this.db.prepare('SELECT * FROM side_threads WHERE id = ?').get(id) as Row | undefined
    return r ? this.toThread(r) : null
  }

  listSideThreads(sessionId: string): SideThread[] {
    const rows = this.db
      .prepare('SELECT * FROM side_threads WHERE session_id = ? ORDER BY created_at, rowid')
      .all(sessionId) as Row[]
    return rows.map((r) => this.toThread(r))
  }

  addExchange(threadId: string, question: string): SideExchange {
    const { n } = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM side_exchanges WHERE thread_id = ?')
      .get(threadId) as { n: number }
    const e: SideExchange = {
      id: randomUUID(),
      threadId,
      seq: n,
      question,
      answer: '',
      status: 'pending',
      createdAt: now()
    }
    this.db
      .prepare(
        'INSERT INTO side_exchanges (id, thread_id, seq, question, answer, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(e.id, threadId, e.seq, question, '', 'pending', e.createdAt)
    return e
  }

  updateExchange(id: string, patch: { answer?: string; status?: SideStatus }): void {
    if (patch.answer !== undefined)
      this.db.prepare('UPDATE side_exchanges SET answer = ? WHERE id = ?').run(patch.answer, id)
    if (patch.status !== undefined)
      this.db.prepare('UPDATE side_exchanges SET status = ? WHERE id = ?').run(patch.status, id)
  }

  /** Finished side exchanges the teacher hasn't been told about yet, oldest first. */
  undeliveredExchanges(
    sessionId: string
  ): Array<{ id: string; quote: string; question: string; answer: string }> {
    return this.db
      .prepare(
        `SELECT e.id, t.quote, e.question, e.answer FROM side_exchanges e
         JOIN side_threads t ON t.id = e.thread_id
         WHERE t.session_id = ? AND e.status = 'done' AND e.delivered = 0
         ORDER BY e.created_at, e.rowid`
      )
      .all(sessionId) as Array<{ id: string; quote: string; question: string; answer: string }>
  }

  /** At launch: a side answer still pending was cut off when the app closed. */
  failPendingExchanges(): void {
    this.db
      .prepare(
        `UPDATE side_exchanges SET status = 'error',
           answer = ?
         WHERE status = 'pending'`
      )
      .run(tMain('main.data.sessions.side_interrupted'))
  }

  markExchangesDelivered(ids: string[]): void {
    const stmt = this.db.prepare('UPDATE side_exchanges SET delivered = 1 WHERE id = ?')
    for (const id of ids) stmt.run(id)
  }

  private toThread(r: Row): SideThread {
    const exchanges = (
      this.db
        .prepare('SELECT * FROM side_exchanges WHERE thread_id = ? ORDER BY seq')
        .all(r.id as string) as Row[]
    ).map((e): SideExchange => ({
      id: e.id as string,
      threadId: e.thread_id as string,
      seq: e.seq as number,
      question: e.question as string,
      answer: e.answer as string,
      status: e.status as SideStatus,
      createdAt: e.created_at as string
    }))
    return {
      id: r.id as string,
      sessionId: r.session_id as string,
      anchorSeq: r.anchor_seq as number,
      quote: r.quote as string,
      createdAt: r.created_at as string,
      exchanges
    }
  }
}

/** What a turn was started with: the text sent to Claude and any photos of working. */
export interface TurnInput {
  text: string
  photoPaths?: string[]
  /** His reply to the waiting plan: the turn moves the lesson to teaching (undone if the turn fails). */
  startTeaching?: boolean
  /** Side exchanges folded into this turn's text; marked delivered once the turn succeeds. */
  sideIds?: string[]
  /** What he did in visuals, folded into this turn's text: each line is kept as told once it succeeds. */
  visualTold?: Array<{ id: string; line: string }>
  /** Practice: this turn answers his request for a hint (the only time give_hint is allowed). */
  hintAsked?: boolean
  /**
   * He picked a step on the lesson map himself: the step he leaves is not finished, so the first
   * move of this turn puts it back among the steps to do instead of marking it done.
   */
  jump?: boolean
  /** He pressed go on the sitting screen: this turn makes the plan (sittings, 2026-12-15). */
  planNow?: boolean
  /**
   * A lesson turn's full header, which `text` starts with. The next turn of the same conversation
   * leaves out the lines this one already gave (token fix 2026-12-15).
   */
  header?: string
}

/** Where a lesson stood just before a turn: everything after `seq` belongs to that turn. */
export interface Checkpoint {
  seq: number
  phase: Phase
  probe: ProbeSummary | null
  plan: PlanNode[] | null
  currentNodeId: string | null
  /** Practice: the open problem as it was, so its hints and verdict can be put back. */
  problem?: Problem | null
}

/** The offer's state, and the question that asks it while it waits ("offered:<check id>"). */
function readOffer(v: unknown): Pick<Session, 'projectOffer' | 'projectOfferCheck'> {
  if (typeof v === 'string' && v.startsWith('offered:'))
    return { projectOffer: 'offered', projectOfferCheck: v.slice('offered:'.length) }
  return { projectOffer: isProjectOffer(v) ? v : 'none', projectOfferCheck: null }
}

function toSession(r: Row): Session {
  return {
    id: r.id as string,
    title: r.title as string,
    goal: r.goal as string,
    phase: r.phase as Phase,
    sdkSessionId: str(r.sdk_session_id),
    probe: parse<ProbeSummary>(r.probe),
    plan: parse<PlanNode[]>(r.plan),
    currentNodeId: str(r.current_node),
    model: r.model as string,
    effort: (r.effort as string | undefined) ?? 'high',
    kind: r.kind === 'practice' || r.kind === 'setup' ? r.kind : 'lesson',
    targets: parse<number[]>(r.targets) ?? [],
    review: r.review === 1,
    shortTitle: str(r.short_title),
    persona: str(r.persona),
    ownStart: r.own_start === 1,
    styleTip: parse<StyleTip>(r.style_tip),
    codeLanguage: str(r.code_language),
    isProject: r.is_project === 1,
    scope: parseOr<Scope>(r.scope),
    doneCard: parseOr<DoneCard>(r.done_card),
    ...readOffer(r.project_offer),
    notes: str(r.notes),
    notesSeq: num(r.notes_seq) ?? null,
    contextTokens: num(r.context_tokens) ?? null,
    contextBase: num(r.context_base) ?? null,
    contextWindow: num(r.context_window) ?? null,
    archivedAt: str(r.archived_at),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string
  }
}

function toCheck(r: Row): Check {
  const c: Check = {
    id: r.id as string,
    sessionId: r.session_id as string,
    messageSeq: r.message_seq as number,
    kind: r.kind as CheckKind,
    prompt: r.prompt as string,
    createdAt: r.created_at as string
  }
  const purpose = str(r.purpose)
  if (purpose) c.purpose = purpose as CheckPurpose
  const nodeId = str(r.node_id)
  if (nodeId) c.nodeId = nodeId
  const options = parse<string[]>(r.options)
  if (options) c.options = options
  const correctIndex = num(r.correct_index)
  if (c.kind === 'question') {
    if (correctIndex === 1) c.single = true
  } else if (correctIndex !== undefined) c.correctIndex = correctIndex
  const expectedLatex = str(r.expected_latex)
  if (expectedLatex) c.expectedLatex = expectedLatex
  const sigFigs = num(r.sig_figs)
  if (sigFigs !== undefined) c.sigFigs = sigFigs
  const explanation = str(r.explanation)
  if (explanation) c.explanation = explanation
  const code = parse<CodeSpec>(r.code_spec)
  if (code) c.code = code
  const answer = parse<Answer>(r.answer)
  if (answer) c.answer = answer
  if (r.verdict !== null && r.verdict !== undefined) c.verdict = r.verdict as Verdict
  const answeredAt = str(r.answered_at)
  if (answeredAt) c.answeredAt = answeredAt
  const regrade = parse<CheckRegrade>(r.regrade)
  if (regrade) c.regrade = regrade
  return c
}

/** A visual still opens when its stored facts can't be read: they only matter while it is built. */
function parseFacts(v: unknown): string[] | null {
  try {
    return parse<string[]>(v)
  } catch {
    return null
  }
}

function toDemo(r: Row): Demo {
  const d: Demo = {
    id: r.id as string,
    sessionId: r.session_id as string,
    messageSeq: r.message_seq as number,
    shownSeq: r.node_id ? ((r.shown_seq as number | null) ?? null) : (r.message_seq as number),
    title: r.title as string,
    brief: r.brief as string,
    status: r.status as Demo['status'],
    createdAt: r.created_at as string
  }
  const nodeId = str(r.node_id)
  if (nodeId) d.nodeId = nodeId
  if (isStoredVisualSkillId(r.skill)) d.skill = r.skill
  const facts = parseFacts(r.facts)
  if (facts) d.facts = facts
  const error = str(r.error)
  if (error) d.error = error
  if (str(r.answers)) d.tried = true
  return d
}
