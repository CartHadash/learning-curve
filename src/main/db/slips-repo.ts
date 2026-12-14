import type { Db } from './connection'
import { displayTitle } from '../../core/lesson/lesson-name'
import {
  oneLine,
  REPLY_EXCERPT_MAX,
  SLIP_TEXT_MAX,
  type Slip,
  type SlipRow
} from '../../core/slips/slips'

/** A slip to save; the time is added here and every text is cut to its limit (callers pick the
 * part of the reply with replyExcerpt). */
export type NewSlip = Omit<Slip, 'id' | 'at'>

interface Row {
  id: number
  at: string
  source: Slip['source']
  kind: Slip['kind']
  what: string
  fix: string | null
  session_id: string | null
  step_id: string | null
  model: string | null
  provider: string | null
  reply_excerpt: string | null
  message_id: string | null
  title: string | null
  short_title: string | null
}

const toSlip = (r: Row): SlipRow => ({
  id: r.id,
  at: r.at,
  source: r.source,
  kind: r.kind,
  what: r.what,
  fix: r.fix,
  sessionId: r.session_id,
  stepId: r.step_id,
  model: r.model,
  provider: r.provider,
  replyExcerpt: r.reply_excerpt,
  messageId: r.message_id,
  lesson: r.title === null ? null : displayTitle({ title: r.title, shortTitle: r.short_title })
})

const SELECT = `SELECT s.*, x.title, x.short_title FROM slips s LEFT JOIN sessions x ON x.id = s.session_id`

/** The mistake log (2026-12-14): kept only in his database, never sent anywhere. */
export class SlipsRepo {
  constructor(private readonly db: Db) {}

  add(s: NewSlip, now = new Date()): SlipRow {
    const fix = s.fix ? oneLine(s.fix, SLIP_TEXT_MAX) : null
    const id = this.db
      .prepare(
        `INSERT INTO slips (at, source, kind, what, fix, session_id, step_id, model, provider,
           reply_excerpt, message_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        now.toISOString(),
        s.source,
        s.kind,
        oneLine(s.what, SLIP_TEXT_MAX),
        fix || null,
        s.sessionId,
        s.stepId,
        s.model,
        s.provider,
        s.replyExcerpt ? s.replyExcerpt.slice(0, REPLY_EXCERPT_MAX) || null : null,
        s.messageId
      ).lastInsertRowid as number
    return this.get(id)!
  }

  get(id: number): SlipRow | null {
    const r = this.db.prepare(`${SELECT} WHERE s.id = ?`).get(id) as unknown as Row | undefined
    return r ? toSlip(r) : null
  }

  /** Newest first. */
  list(): SlipRow[] {
    return (
      this.db.prepare(`${SELECT} ORDER BY s.at DESC, s.id DESC`).all() as unknown as Row[]
    ).map(toSlip)
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM slips WHERE id = ?').run(id)
  }

  /** The replies in this lesson he has marked as wrong (their message ids). */
  flagged(sessionId: string): string[] {
    return (
      this.db
        .prepare(
          `SELECT DISTINCT message_id AS m FROM slips
           WHERE session_id = ? AND source = 'learner' AND message_id IS NOT NULL`
        )
        .all(sessionId) as Array<{ m: string }>
    ).map((r) => r.m)
  }

  /** His mark on one reply, if any. */
  byMessage(messageId: string): SlipRow | null {
    const r = this.db
      .prepare(`${SELECT} WHERE s.message_id = ? AND s.source = 'learner' ORDER BY s.id DESC`)
      .get(messageId) as unknown as Row | undefined
    return r ? toSlip(r) : null
  }

  /** Sets the note on his mark. */
  setNote(id: number, note: string): SlipRow | null {
    this.db.prepare('UPDATE slips SET what = ? WHERE id = ?').run(oneLine(note, SLIP_TEXT_MAX), id)
    return this.get(id)
  }

  /** The lesson and text of one message, to mark it (null when there is no such message). */
  message(id: string): { sessionId: string; role: string; markdown: string } | null {
    const r = this.db
      .prepare('SELECT session_id AS sessionId, role, markdown FROM messages WHERE id = ?')
      .get(id) as { sessionId: string; role: string; markdown: string } | undefined
    return r ?? null
  }

  /** Takes his mark off a reply. */
  unflag(messageId: string): void {
    this.db.prepare("DELETE FROM slips WHERE message_id = ? AND source = 'learner'").run(messageId)
  }
}
