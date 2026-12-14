import { randomUUID } from 'node:crypto'
import { transaction, type Db } from './connection'
import type { TrackerImport } from '../../core/marks/tracker-import'
import type {
  Assessment,
  ResultWithTopics,
  TopicMark,
  TopicNote,
  TopicRow
} from '../../core/marks/types'
import { RECENT_DAYS, daysBefore, isGap, topicScore } from '../../core/marks/topic-stats'
import { tMain } from '../language/i18n'

type Row = Record<string, unknown>
const MATH = 'math-aa-hl'
const bool = (v: unknown): boolean | null => (v === null || v === undefined ? null : v === 1)

/** Confirmed marks: results with per-topic marks, his topic notes and assessments. */
export class MarksRepo {
  constructor(private readonly db: Db) {}

  /** Stores an AA HL Tracker import. Rows keep their tracker ids, so importing again updates them. */
  importTracker(t: TrackerImport): { papers: number; notes: number; assessments: number } {
    const result = this.db.prepare(
      `INSERT INTO results (subject_id, source, source_id, name, date, got, max, t_allowed, t_used,
         calc, timed, well, improve, created_at)
       VALUES (?, 'tracker', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source, source_id) DO UPDATE SET name = excluded.name, date = excluded.date,
         got = excluded.got, max = excluded.max, t_allowed = excluded.t_allowed,
         t_used = excluded.t_used, calc = excluded.calc, timed = excluded.timed,
         well = excluded.well, improve = excluded.improve
       RETURNING id`
    )
    const clearTopics = this.db.prepare('DELETE FROM result_topics WHERE result_id = ?')
    const topic = this.db.prepare(
      'INSERT INTO result_topics (result_id, topic_id, got, max) VALUES (?, ?, ?, ?)'
    )
    const note = this.db.prepare(
      `INSERT INTO topic_notes (topic_id, note, may, severity, suggestion) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(topic_id) DO UPDATE SET note = excluded.note, may = excluded.may,
         severity = excluded.severity, suggestion = excluded.suggestion`
    )
    const assessment = this.db.prepare(
      `INSERT INTO assessments (source_id, subject_id, name, date, kind, papers, reported, target, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source_id) DO UPDATE SET name = excluded.name, date = excluded.date,
         kind = excluded.kind, papers = excluded.papers, reported = excluded.reported,
         target = excluded.target, note = excluded.note`
    )
    const now = new Date().toISOString()
    this.db.exec('BEGIN')
    try {
      for (const p of t.papers) {
        const { id } = result.get(
          MATH,
          p.sourceId,
          p.name,
          p.date,
          p.got,
          p.max,
          p.tAllowed,
          p.tUsed,
          p.calc,
          p.timed === null ? null : p.timed ? 1 : 0,
          p.well,
          p.improve,
          now
        ) as { id: number }
        clearTopics.run(id)
        for (const m of p.topics) topic.run(id, m.topicId, m.got, m.max)
      }
      for (const n of t.notes) note.run(n.topicId, n.note, n.may, n.severity, n.suggestion)
      for (const a of t.assessments)
        assessment.run(
          a.sourceId,
          MATH,
          a.name,
          a.date,
          a.kind,
          JSON.stringify(a.papers),
          a.reported,
          a.target,
          a.note
        )
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    return { papers: t.papers.length, notes: t.notes.length, assessments: t.assessments.length }
  }

  /** A subject's confirmed results, newest first, each with its per-topic marks. */
  results(subjectId: string): ResultWithTopics[] {
    const rows = this.db
      .prepare('SELECT * FROM results WHERE subject_id = ? ORDER BY date DESC, id DESC')
      .all(subjectId) as Row[]
    const topics = this.db.prepare(
      'SELECT topic_id, got, max FROM result_topics WHERE result_id = ? ORDER BY rowid'
    )
    return rows.map((r) => ({
      id: r.id as number,
      subjectId: r.subject_id as string,
      source: r.source as string,
      sourceId: r.source_id as string,
      name: r.name as string,
      date: r.date as string,
      got: r.got as number,
      max: r.max as number,
      tAllowed: (r.t_allowed as number | null) ?? null,
      tUsed: (r.t_used as number | null) ?? null,
      calc: (r.calc as string | null) ?? null,
      timed: bool(r.timed),
      well: (r.well as string | null) ?? null,
      improve: (r.improve as string | null) ?? null,
      topics: (topics.all(r.id as number) as Row[]).map((t): TopicMark => ({
        topicId: t.topic_id as string,
        got: t.got as number,
        max: t.max as number
      }))
    }))
  }

  notes(): TopicNote[] {
    return (this.db.prepare('SELECT * FROM topic_notes ORDER BY topic_id').all() as Row[]).map(
      (r) => ({
        topicId: r.topic_id as string,
        note: (r.note as string | null) ?? null,
        may: (r.may as TopicNote['may']) ?? null,
        severity: (r.severity as number | null) ?? null,
        suggestion: (r.suggestion as string | null) ?? null
      })
    )
  }

  assessments(subjectId: string): Assessment[] {
    return (
      this.db
        .prepare('SELECT * FROM assessments WHERE subject_id = ? ORDER BY date DESC, id DESC')
        .all(subjectId) as Row[]
    ).map((r) => ({
      id: r.id as number,
      sourceId: r.source_id as string,
      subjectId: r.subject_id as string,
      name: r.name as string,
      date: r.date as string,
      kind: r.kind as string,
      papers: JSON.parse(r.papers as string) as Assessment['papers'],
      reported: (r.reported as string | null) ?? null,
      target: (r.target as number | null) ?? null,
      note: (r.note as string | null) ?? null
    }))
  }

  /** A confirmed marking of one of his attempts: the result, its marks by topic, and a mistake
   * for each part where marks were lost. Confirming again replaces them. */
  recordAttempt(r: AttemptRecord): number {
    // A savepoint, so confirming a marking can wrap this in its own unit.
    return transaction(this.db, () => {
      const { id } = this.db
        .prepare(
          `INSERT INTO results (subject_id, source, source_id, name, date, got, max, t_allowed,
           t_used, calc, timed, well, improve, created_at)
         VALUES (?, 'app', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
         ON CONFLICT(source, source_id) DO UPDATE SET subject_id = excluded.subject_id,
           name = excluded.name, date = excluded.date, got = excluded.got, max = excluded.max,
           t_allowed = excluded.t_allowed, t_used = excluded.t_used, calc = excluded.calc,
           timed = excluded.timed, well = excluded.well
         RETURNING id`
        )
        .get(
          r.subjectId,
          r.attemptId,
          r.name,
          r.date,
          r.got,
          r.max,
          r.tAllowed,
          r.tUsed,
          r.calc,
          r.timed ? 1 : 0,
          r.well,
          new Date().toISOString()
        ) as { id: number }
      this.db.prepare('DELETE FROM result_topics WHERE result_id = ?').run(id)
      this.db.prepare('DELETE FROM mistakes WHERE result_id = ?').run(id)
      const byTopic = new Map<string, { got: number; max: number }>()
      for (const p of r.parts) {
        if (!p.topicId) continue
        const t = byTopic.get(p.topicId) ?? { got: 0, max: 0 }
        byTopic.set(p.topicId, { got: t.got + p.awarded, max: t.max + p.marks })
      }
      const topic = this.db.prepare(
        'INSERT INTO result_topics (result_id, topic_id, got, max) VALUES (?, ?, ?, ?)'
      )
      for (const [topicId, t] of byTopic) topic.run(id, topicId, t.got, t.max)
      const mistake = this.db.prepare(
        'INSERT INTO mistakes (result_id, topic_id, pattern, lost, date) VALUES (?, ?, ?, ?, ?)'
      )
      for (const p of r.parts)
        if (p.awarded < p.marks && p.pattern)
          mistake.run(id, p.topicId, p.pattern, p.marks - p.awarded, r.date)
      return id
    })
  }

  /** A paper his teacher marked: the mark he got and the topics he struggled with. Its marks
   * never count toward a topic's percentage, because they aren't split by topic. */
  addSchoolResult(r: {
    subjectId: string
    name: string
    date: string
    got: number
    max: number
    struggled: string[]
    note: string | null
  }): number {
    if (!(r.max > 0) || !(r.got >= 0) || r.got > r.max)
      throw new Error(tMain('main.data.marks.mark_range'))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new Error(tMain('main.data.marks.date_needed'))
    if (!r.name.trim()) throw new Error(tMain('main.data.marks.name_needed'))
    this.db.exec('BEGIN')
    try {
      const { id } = this.db
        .prepare(
          `INSERT INTO results (subject_id, source, source_id, name, date, got, max, improve, created_at)
           VALUES (?, 'school', ?, ?, ?, ?, ?, ?, ?) RETURNING id`
        )
        .get(
          r.subjectId,
          randomUUID(),
          r.name.trim(),
          r.date,
          r.got,
          r.max,
          r.note?.trim() || null,
          new Date().toISOString()
        ) as { id: number }
      const add = this.db.prepare(
        'INSERT OR IGNORE INTO result_struggles (result_id, topic_id) VALUES (?, ?)'
      )
      for (const t of r.struggled) add.run(id, t)
      this.db.exec('COMMIT')
      return id
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** Deletes a teacher-marked paper he typed in. Other results come from marking or the tracker
   * and are never deleted here. */
  deleteResult(id: number): void {
    const r = this.db.prepare('SELECT source FROM results WHERE id = ?').get(id) as
      { source: string } | undefined
    if (!r) return
    if (r.source !== 'school') throw new Error(tMain('main.data.marks.only_school_delete'))
    this.db.prepare('DELETE FROM results WHERE id = ?').run(id)
  }

  /** The topics he struggled with on teacher-marked papers, newest first. */
  struggles(subjectId: string): Array<{ topicId: string; date: string; resultId: number }> {
    return (
      this.db
        .prepare(
          `SELECT s.topic_id, r.date, r.id FROM result_struggles s JOIN results r ON r.id = s.result_id
           WHERE r.subject_id = ? ORDER BY r.date DESC, s.topic_id`
        )
        .all(subjectId) as Row[]
    ).map((x) => ({
      topicId: x.topic_id as string,
      date: x.date as string,
      resultId: x.id as number
    }))
  }

  /** The subject's topics that have marks or struggles, each with its score, level, trend and
   * whether it's an exam-execution gap. `overall` is the overall boundary (grades 1→7). */
  topicTable(
    subjectId: string,
    today: string,
    understood: (topicId: string) => boolean,
    overall: number[] | null
  ): TopicRow[] {
    const attempts = this.db
      .prepare(
        `SELECT t.topic_id, t.got, t.max, r.date FROM result_topics t JOIN results r ON r.id = t.result_id
         WHERE r.subject_id = ?`
      )
      .all(subjectId) as Row[]
    const byTopic = new Map<string, Array<{ date: string; got: number; max: number }>>()
    for (const a of attempts) {
      const list = byTopic.get(a.topic_id as string) ?? []
      list.push({ date: a.date as string, got: a.got as number, max: a.max as number })
      byTopic.set(a.topic_id as string, list)
    }
    const struggles = this.struggles(subjectId)
    const recent = daysBefore(today, RECENT_DAYS)
    const ids = new Set([...byTopic.keys(), ...struggles.map((s) => s.topicId)])
    const grade6 = overall && overall.length >= 6 ? overall[5] : null
    return [...ids].map((topicId) => {
      const score = topicScore(byTopic.get(topicId) ?? [], overall)
      const mine = struggles.filter((s) => s.topicId === topicId)
      return {
        topicId,
        ...score,
        struggled: mine.length,
        gap: isGap({
          understood: understood(topicId),
          percent: score.percent,
          grade6,
          struggledRecently: mine.some((s) => s.date.slice(0, 10) >= recent)
        })
      }
    })
  }

  /** His mistake journal, for one subject or all. */
  mistakes(subjectId: string | null): MistakeRow[] {
    const rows = (
      subjectId
        ? this.db
            .prepare(
              `SELECT m.* FROM mistakes m JOIN results r ON r.id = m.result_id
               WHERE r.subject_id = ? ORDER BY m.date DESC, m.id DESC`
            )
            .all(subjectId)
        : this.db.prepare('SELECT * FROM mistakes ORDER BY date DESC, id DESC').all()
    ) as Row[]
    return rows.map((m) => ({
      pattern: m.pattern as string,
      lost: m.lost as number,
      date: m.date as string,
      topicId: (m.topic_id as string | null) ?? null
    }))
  }
}

export interface AttemptRecord {
  attemptId: string
  subjectId: string
  name: string
  date: string
  got: number
  max: number
  tAllowed: number
  tUsed: number
  calc: string
  timed: boolean
  well: string | null
  parts: Array<{ topicId: string | null; awarded: number; marks: number; pattern: string | null }>
}

export interface MistakeRow {
  pattern: string
  lost: number
  date: string
  topicId: string | null
}
