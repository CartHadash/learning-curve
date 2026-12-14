import { randomUUID } from 'node:crypto'
import type { Db } from './connection'
import type { CatalogSubject } from '../../core/subjects/catalog'
import type { Subject, Topic } from '../../core/subjects/types'
import type { BoundaryRow } from '../../core/marks/boundaries'
import type { Boundary } from '../../core/marks/types'
import type { SessionTag } from '../../core/subjects/types'
import type { TopicEvidence } from '../../core/subjects/proficiency'
import { understood } from '../../core/marks/understood'
import { SessionsRepo } from './sessions-repo'
import { tMain } from '../language/i18n'

type Row = Record<string, unknown>

const toSubject = (r: Row): Subject => ({
  id: r.id as string,
  name: r.name as string,
  short: r.short as string,
  level: r.level as Subject['level'],
  colour: r.colour as string,
  pdfName: (r.pdf_name as string | null) ?? null,
  grading: r.grading as Subject['grading'],
  position: r.position as number,
  draft: r.draft === 1,
  track: r.track === 1
})

const toTopic = (r: Row): Topic => ({
  id: r.id as string,
  subjectId: r.subject_id as string,
  area: r.area as string,
  areaName: r.area_name as string,
  code: r.code as string,
  name: r.name as string,
  position: r.position as number,
  draft: r.draft === 1,
  edited: r.edited === 1
})

const TIMEZONE_KEY = 'exam_timezone'
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** His subjects and topic lists. The built-in catalogue seeds them; his edits always win. */
export class SubjectsRepo {
  constructor(private readonly db: Db) {}

  private upsertEntry(s: CatalogSubject, position: number): void {
    this.db
      .prepare(
        `INSERT INTO subjects (id, name, short, level, colour, pdf_name, grading, aliases, position, draft)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET pdf_name = excluded.pdf_name, aliases = excluded.aliases,
           grading = excluded.grading, colour = excluded.colour`
      )
      .run(
        s.id,
        s.name,
        s.short,
        s.level,
        s.colour,
        s.pdfName,
        s.grading,
        JSON.stringify(s.aliases),
        position,
        s.draft ? 1 : 0
      )
    const topic = this.db.prepare(
      `INSERT INTO topics (id, subject_id, area, area_name, code, name, position, draft)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET area = excluded.area, area_name = excluded.area_name,
         code = excluded.code, name = excluded.name, position = excluded.position
       WHERE topics.edited = 0 AND topics.removed = 0`
    )
    const areas = new Map(s.areas.map((a) => [a.id, a.name]))
    s.topics.forEach((t, j) => {
      topic.run(t.id, s.id, t.area, areas.get(t.area) ?? t.area, t.code, t.name, j, s.draft ? 1 : 0)
    })
  }

  /** Copies the catalogue in. Safe on every start: it adds what's new and refreshes only topics
   * he hasn't edited or removed. */
  seed(catalog: readonly CatalogSubject[]): void {
    const removed = new Set(
      (
        this.db.prepare('SELECT id FROM subjects WHERE removed = 1').all() as Array<{ id: string }>
      ).map((r) => r.id)
    )
    this.db.exec('BEGIN')
    try {
      catalog.forEach((s, i) => {
        if (removed.has(s.id)) return
        this.upsertEntry(s, i)
      })
      this.dropRetired(catalog)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** One catalogue subject, areas and topics included, at the end of the list; a subject already
   * there keeps its place. The setup uses it for the IB subject he named. */
  seedOne(s: CatalogSubject): void {
    const pos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM subjects')
      .get() as { p: number }
    this.db.exec('BEGIN')
    try {
      this.upsertEntry(s, pos.p)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** Subjects and topics the catalogue no longer has go, unless he edited or uses them. */
  private dropRetired(catalog: readonly CatalogSubject[]): void {
    const keepSubjects = new Set(catalog.map((s) => s.id))
    const keepTopics = new Set(catalog.flatMap((s) => s.topics.map((t) => t.id)))
    const used = (sql: string, id: string): boolean => !!this.db.prepare(sql).get(id)
    const topicUsed = (id: string): boolean =>
      used('SELECT 1 FROM session_topics WHERE topic_id = ?', id) ||
      used('SELECT 1 FROM result_topics WHERE topic_id = ?', id) ||
      used('SELECT 1 FROM topic_notes WHERE topic_id = ?', id)
    // Subjects he created (custom) are never "retired" with the catalogue.
    const subjects = this.db
      .prepare('SELECT id FROM subjects WHERE track = 0 AND removed = 0 AND custom = 0')
      .all() as Row[]
    for (const { id } of subjects as Array<{ id: string }>) {
      if (keepSubjects.has(id)) continue
      const inUse =
        used('SELECT 1 FROM session_topics WHERE subject_id = ?', id) ||
        used('SELECT 1 FROM results WHERE subject_id = ?', id) ||
        used('SELECT 1 FROM assessments WHERE subject_id = ?', id) ||
        (this.db.prepare('SELECT id FROM topics WHERE subject_id = ?').all(id) as Row[]).some((t) =>
          topicUsed(t.id as string)
        )
      if (inUse) continue
      for (const table of ['grade_boundaries', 'topics'])
        this.db.prepare(`DELETE FROM ${table} WHERE subject_id = ?`).run(id)
      this.db.prepare('DELETE FROM subjects WHERE id = ?').run(id)
    }
    const topics = this.db
      .prepare('SELECT id FROM topics WHERE edited = 0 AND removed = 0')
      .all() as Row[]
    const retire = this.db.prepare('UPDATE topics SET removed = 1 WHERE id = ?')
    for (const { id } of topics as Array<{ id: string }>)
      if (!keepTopics.has(id) && !topicUsed(id)) retire.run(id)
  }

  /** His subjects, leaving out those he removed. */
  subjects(): Subject[] {
    return (
      this.db
        .prepare('SELECT * FROM subjects WHERE removed = 0 ORDER BY track, position, name')
        .all() as Row[]
    ).map(toSubject)
  }

  list(): Subject[] {
    return this.subjects()
  }

  /** Every subject row, those he removed included (their ids and colours stay taken). */
  listAll(): Array<Subject & { removed: boolean }> {
    return (
      this.db.prepare('SELECT * FROM subjects ORDER BY track, position, name').all() as Row[]
    ).map((r) => ({ ...toSubject(r), removed: r.removed === 1 }))
  }

  /** A new subject at the end of the list. */
  create(s: {
    id: string
    name: string
    short: string
    level: string
    colour: string
    grading: Subject['grading']
    draft: boolean
  }): void {
    const pos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM subjects')
      .get() as { p: number }
    this.db
      .prepare(
        `INSERT INTO subjects (id, name, short, level, colour, grading, position, draft, custom)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(s.id, s.name, s.short, s.level, s.colour, s.grading, pos.p, s.draft ? 1 : 0)
  }

  /** Hides a subject (or brings it back); the catalogue never seeds a removed one again. */
  setRemoved(id: string, removed: boolean): void {
    this.db.prepare('UPDATE subjects SET removed = ? WHERE id = ?').run(removed ? 1 : 0, id)
  }

  update(id: string, patch: { level?: string; name?: string }): void {
    if (patch.level !== undefined)
      this.db.prepare('UPDATE subjects SET level = ? WHERE id = ?').run(patch.level, id)
    if (patch.name !== undefined)
      this.db.prepare('UPDATE subjects SET name = ? WHERE id = ?').run(patch.name, id)
  }

  subject(id: string): Subject | null {
    const r = this.db.prepare('SELECT * FROM subjects WHERE id = ?').get(id) as Row | undefined
    return r ? toSubject(r) : null
  }

  topics(subjectId: string): Topic[] {
    return (
      this.db
        .prepare(
          'SELECT * FROM topics WHERE subject_id = ? AND removed = 0 ORDER BY position, name'
        )
        .all(subjectId) as Row[]
    ).map(toTopic)
  }

  allTopics(): Topic[] {
    return (
      this.db
        .prepare(
          `SELECT t.* FROM topics t JOIN subjects s ON s.id = t.subject_id
           WHERE t.removed = 0 ORDER BY s.position, t.position`
        )
        .all() as Row[]
    ).map(toTopic)
  }

  topic(id: string): Topic | null {
    const r = this.db.prepare('SELECT * FROM topics WHERE id = ? AND removed = 0').get(id) as
      Row | undefined
    return r ? toTopic(r) : null
  }

  /** A clean topic name for this subject, or a plain error (empty, too long, or already used). */
  private topicName(subjectId: string, name: string, self?: string): string {
    const n = name.trim()
    if (!n) throw new Error(tMain('main.data.topics.needs_name'))
    if (n.length > 120) throw new Error(tMain('main.data.topics.too_long'))
    const clash = this.db
      .prepare(
        'SELECT name FROM topics WHERE subject_id = ? AND removed = 0 AND lower(name) = lower(?) AND id != ?'
      )
      .get(subjectId, n, self ?? '') as { name: string } | undefined
    if (clash) {
      const s = this.subject(subjectId)
      throw new Error(
        s
          ? tMain('main.data.topics.clash', { subject: `${s.short} ${s.level}`, name: clash.name })
          : tMain('main.data.topics.clash_unknown', { name: clash.name })
      )
    }
    return n
  }

  renameTopic(id: string, name: string): void {
    const t = this.topic(id)
    if (!t) throw new Error(tMain('main.data.topics.gone'))
    const n = this.topicName(t.subjectId, name, id)
    this.db.prepare('UPDATE topics SET name = ?, edited = 1 WHERE id = ?').run(n, id)
  }

  /** Whether he created this subject himself (the catalogue's subjects are not custom). */
  isCustom(id: string): boolean {
    const r = this.db.prepare('SELECT custom FROM subjects WHERE id = ?').get(id) as
      { custom: number } | undefined
    return r?.custom === 1
  }

  /** Swaps a subject's earlier draft topics for a new draft list. Topics he edited or added
   * himself stay, and so do their places; the new ones follow after them. */
  replaceDraftTopics(
    subjectId: string,
    areas: ReadonlyArray<{
      code: string
      name: string
      topics: ReadonlyArray<{ code: string; name: string }>
    }>
  ): void {
    if (!this.isCustom(subjectId))
      throw new Error(
        'Drafts only replace the topics of a subject he created, not a catalogue one.'
      )
    this.db.exec('BEGIN')
    try {
      this.db
        .prepare(
          'UPDATE topics SET removed = 1 WHERE subject_id = ? AND draft = 1 AND edited = 0 AND removed = 0'
        )
        .run(subjectId)
      const pos = this.db
        .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM topics WHERE subject_id = ?')
        .get(subjectId) as { p: number }
      const taken = new Set(this.topics(subjectId).map((t) => t.name.toLowerCase()))
      const insert = this.db.prepare(
        `INSERT INTO topics (id, subject_id, area, area_name, code, name, position, draft)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      let at = pos.p
      for (const a of areas)
        for (const t of a.topics) {
          if (taken.has(t.name.toLowerCase())) continue
          taken.add(t.name.toLowerCase())
          insert.run(
            `d_${randomUUID().slice(0, 8)}`,
            subjectId,
            a.code,
            a.name,
            t.code,
            t.name,
            at++
          )
        }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  addTopic(subjectId: string, area: string, name: string): Topic {
    const n = this.topicName(subjectId, name)
    const areaRow = this.db
      .prepare('SELECT area_name, draft FROM topics WHERE subject_id = ? AND area = ? LIMIT 1')
      .get(subjectId, area) as { area_name: string; draft: number } | undefined
    const pos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM topics WHERE subject_id = ?')
      .get(subjectId) as { p: number }
    const id = `u_${randomUUID().slice(0, 8)}`
    this.db
      .prepare(
        `INSERT INTO topics (id, subject_id, area, area_name, code, name, position, draft, edited)
         VALUES (?, ?, ?, ?, '', ?, ?, ?, 1)`
      )
      .run(id, subjectId, area, areaRow?.area_name ?? area, n, pos.p, areaRow?.draft ?? 0)
    return this.topic(id)!
  }

  /** Hides a topic, unless a lesson tag, a result or a tracker note uses it. */
  removeTopic(id: string): { ok: true } | { ok: false; usedIn: string[] } {
    const count = (sql: string): number => (this.db.prepare(sql).get(id) as { n: number }).n
    const usedIn: string[] = []
    const lessons = count(
      'SELECT COUNT(DISTINCT session_id) AS n FROM session_topics WHERE topic_id = ?'
    )
    if (lessons) usedIn.push(tMain('main.data.topics.used_lessons', { count: lessons }))
    const results = count('SELECT COUNT(*) AS n FROM result_topics WHERE topic_id = ?')
    if (results) usedIn.push(tMain('main.data.topics.used_marked', { count: results }))
    if (count('SELECT COUNT(*) AS n FROM topic_notes WHERE topic_id = ?'))
      usedIn.push(tMain('main.data.topics.used_tracker_note'))
    if (usedIn.length) return { ok: false, usedIn }
    this.db.prepare('UPDATE topics SET removed = 1, edited = 1 WHERE id = ?').run(id)
    return { ok: true }
  }

  /** A learning track (non-IB): a subject with no topic list. Reuses one with the same name. */
  addTrack(name: string): Subject {
    const n = name.trim()
    if (!n) throw new Error(tMain('main.data.topics.track_needs_name'))
    const existing = this.db
      .prepare('SELECT * FROM subjects WHERE track = 1 AND lower(name) = lower(?)')
      .get(n) as Row | undefined
    if (existing) return toSubject(existing)
    const id = `track_${randomUUID().slice(0, 8)}`
    const pos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM subjects')
      .get() as {
      p: number
    }
    this.db
      .prepare(
        `INSERT INTO subjects (id, name, short, level, colour, grading, position, track)
         VALUES (?, ?, ?, 'track', '#94A3B8', 'numeric', ?, 1)`
      )
      .run(id, n, n, pos.p)
    return this.subject(id)!
  }

  /** The subject a free-text name refers to ("Maths AA HL" → math-aa-hl), or null. Aliases are
   * matched as whole words, longest first, so "cs" never matches inside "physics". */
  matchSubject(text: string): string | null {
    const t = text.toLowerCase()
    const candidates = (
      this.db.prepare('SELECT id, aliases FROM subjects WHERE track = 0').all() as Row[]
    ).flatMap((r) =>
      (JSON.parse(r.aliases as string) as string[]).map((a) => ({ id: r.id as string, alias: a }))
    )
    candidates.sort((a, b) => b.alias.length - a.alias.length)
    const hit = candidates.find((c) =>
      new RegExp(`(^|[^\\p{L}\\p{N}])${escape(c.alias)}($|[^\\p{L}\\p{N}])`, 'u').test(t)
    )
    return hit?.id ?? null
  }

  /** Fills subject_id on papers and past papers from their free-text subject; returns how many. */
  linkPapers(): number {
    let n = 0
    for (const table of ['papers', 'past_papers']) {
      const rows = this.db
        .prepare(`SELECT id, subject FROM ${table} WHERE subject_id IS NULL`)
        .all() as Row[]
      const set = this.db.prepare(`UPDATE ${table} SET subject_id = ? WHERE id = ?`)
      for (const r of rows) {
        const id = this.matchSubject(r.subject as string)
        if (id) {
          set.run(id, r.id as string | number)
          n++
        }
      }
    }
    return n
  }

  /** Saves the boundaries for his subjects in his time zone (core subjects have one set). Rows he
   * edited are kept. Returns the subjects saved and those the PDF didn't have. */
  importBoundaries(
    rows: BoundaryRow[],
    timezone: number,
    source: string
  ): { saved: string[]; missing: string[] } {
    const saved: string[] = []
    const missing: string[] = []
    if ([1, 2, 3].includes(timezone))
      this.db
        .prepare(
          `INSERT INTO settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .run(TIMEZONE_KEY, String(timezone))
    const upsert = this.db.prepare(
      `INSERT INTO grade_boundaries (subject_id, component, max, bounds, source, timezone)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(subject_id, component) DO UPDATE SET max = excluded.max, bounds = excluded.bounds,
         source = excluded.source, timezone = excluded.timezone
       WHERE grade_boundaries.source <> 'edited'`
    )
    for (const s of this.subjects()) {
      if (s.track || !s.pdfName) continue
      const want = s.pdfName.toLowerCase()
      const mine = rows.filter(
        (r) =>
          r.subject.toLowerCase() === want &&
          (s.level === 'core' ? r.level === 'core' : r.level === s.level && r.timezone === timezone)
      )
      if (!mine.length) {
        missing.push(s.id)
        continue
      }
      for (const r of mine)
        upsert.run(
          s.id,
          r.component.toLowerCase(),
          r.max,
          JSON.stringify(r.lower),
          source,
          r.timezone
        )
      saved.push(s.id)
    }
    return { saved, missing }
  }

  /** His exam time zone (1–3), remembered from the last boundaries import; null before one. */
  timezone(): number | null {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(TIMEZONE_KEY) as
      { value: string } | undefined
    return r ? Number(r.value) : null
  }

  boundaries(subjectId: string): Boundary[] {
    return (
      this.db
        .prepare(
          `SELECT * FROM grade_boundaries WHERE subject_id = ?
           ORDER BY component = 'overall' DESC, component`
        )
        .all(subjectId) as Row[]
    ).map((r) => ({
      subjectId: r.subject_id as string,
      component: r.component as string,
      max: r.max as number,
      lower: JSON.parse(r.bounds as string) as number[],
      source: r.source as string,
      timezone: r.timezone as number
    }))
  }

  /** His edit of one component's boundaries; a later import never overwrites it. */
  setBoundary(subjectId: string, component: string, lower: number[]): void {
    const s = this.subject(subjectId)
    if (!s) throw new Error(tMain('main.data.topics.unknown_subject'))
    const grades = s.grading === 'letter' ? 5 : s.grading === 'none' ? 0 : 7
    if (lower.length !== grades || lower.some((n) => !Number.isFinite(n) || n < 0))
      throw new Error(tMain('main.data.topics.boundaries_count', { count: grades }))
    if (lower.some((n, i) => i > 0 && n <= lower[i - 1]))
      throw new Error(tMain('main.data.topics.boundaries_order'))
    const existing = this.db
      .prepare('SELECT max FROM grade_boundaries WHERE subject_id = ? AND component = ?')
      .get(subjectId, component) as { max: number } | undefined
    const max = Math.max(
      existing?.max ?? (component === 'overall' ? 100 : 0),
      lower[lower.length - 1]
    )
    this.db
      .prepare(
        `INSERT INTO grade_boundaries (subject_id, component, max, bounds, source, timezone)
         VALUES (?, ?, ?, ?, 'edited', 0)
         ON CONFLICT(subject_id, component) DO UPDATE SET bounds = excluded.bounds, max = excluded.max,
           source = 'edited'`
      )
      .run(subjectId, component, max, JSON.stringify(lower))
  }

  /** A session's topic tags (topicId null for a learning track). */
  /** Each lesson's confirmed subject (its first, by subject id), in one query, for the sidebar. */
  /** Each lesson's subject: its confirmed tag if it has one, otherwise a suggested one. */
  sessionSubjects(): Map<string, string> {
    const rows = this.db
      .prepare(
        `SELECT session_id, subject_id FROM session_topics
         ORDER BY confirmed DESC, subject_id`
      )
      .all() as Row[]
    const out = new Map<string, string>()
    for (const r of rows)
      if (!out.has(r.session_id as string)) out.set(r.session_id as string, r.subject_id as string)
    return out
  }

  confirmedSubjects(): Map<string, string> {
    const rows = this.db
      .prepare(
        'SELECT session_id, MIN(subject_id) AS subject_id FROM session_topics WHERE confirmed = 1 GROUP BY session_id'
      )
      .all() as Row[]
    return new Map(rows.map((r) => [r.session_id as string, r.subject_id as string]))
  }

  tags(sessionId: string): SessionTag[] {
    return (
      this.db
        .prepare('SELECT * FROM session_topics WHERE session_id = ? ORDER BY subject_id, topic_id')
        .all(sessionId) as Row[]
    ).map((r) => ({
      sessionId: r.session_id as string,
      subjectId: r.subject_id as string,
      topicId: (r.topic_id as string) || null,
      confirmed: r.confirmed === 1,
      by: r.by as SessionTag['by']
    }))
  }

  private hasConfirmed(sessionId: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM session_topics WHERE session_id = ? AND confirmed = 1')
      .get(sessionId)
  }

  private insertTags(
    sessionId: string,
    tags: Array<{ subjectId: string; topicId: string | null }>,
    confirmed: boolean,
    by: SessionTag['by']
  ): void {
    const ins = this.db.prepare(
      `INSERT OR IGNORE INTO session_topics (session_id, subject_id, topic_id, confirmed, by)
       VALUES (?, ?, ?, ?, ?)`
    )
    for (const t of tags) ins.run(sessionId, t.subjectId, t.topicId ?? '', confirmed ? 1 : 0, by)
  }

  /** Claude's suggestion, replacing its earlier one. Never touches tags he has confirmed. */
  suggestTags(sessionId: string, topicIds: string[]): void {
    if (this.hasConfirmed(sessionId)) return
    this.db.prepare('DELETE FROM session_topics WHERE session_id = ?').run(sessionId)
    const tags = topicIds
      .map((id) => this.topic(id))
      .filter((t): t is Topic => t !== null)
      .map((t) => ({ subjectId: t.subjectId, topicId: t.id }))
    this.insertTags(sessionId, tags, false, 'claude')
  }

  /** He accepted the plan (or the practice start): the suggested tags stand. */
  confirmTags(sessionId: string): void {
    this.db.prepare('UPDATE session_topics SET confirmed = 1 WHERE session_id = ?').run(sessionId)
  }

  /** His own choice of tags, replacing all others. */
  setTags(sessionId: string, tags: Array<{ subjectId: string; topicId: string | null }>): void {
    for (const t of tags) {
      const subject = this.subject(t.subjectId)
      if (!subject) throw new Error(tMain('main.data.topics.unknown_subject'))
      if (t.topicId !== null && this.topic(t.topicId)?.subjectId !== t.subjectId)
        throw new Error(tMain('main.data.topics.unknown_topic_for', { subject: subject.name }))
    }
    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM session_topics WHERE session_id = ?').run(sessionId)
      this.insertTags(sessionId, tags, true, 'him')
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** A practice session starts with the confirmed tags of the lessons its ideas came from. */
  inheritTags(sessionId: string, lessonIds: string[]): void {
    if (!lessonIds.length || this.hasConfirmed(sessionId)) return
    const rows = this.db
      .prepare(
        `SELECT DISTINCT subject_id, topic_id FROM session_topics
         WHERE confirmed = 1 AND session_id IN (${lessonIds.map(() => '?').join(', ')})`
      )
      .all(...lessonIds) as Row[]
    this.insertTags(
      sessionId,
      rows.map((r) => ({
        subjectId: r.subject_id as string,
        topicId: (r.topic_id as string) || null
      })),
      false,
      'claude'
    )
  }

  /** What is known about each topic he has studied in a subject: its marks from papers, and his
   * answers in lessons and practice he confirmed as being on it. Topics with neither are left out. */
  topicEvidence(subjectId: string): TopicEvidence[] {
    const out = new Map<string, TopicEvidence>()
    const at = (topicId: string): TopicEvidence => {
      let e = out.get(topicId)
      if (!e) out.set(topicId, (e = { topicId, paperGot: 0, paperMax: 0, answers: 0, right: 0 }))
      return e
    }
    const tagged = this.db
      .prepare(
        `SELECT st.topic_id, c.verdict, c.answer FROM session_topics st
         LEFT JOIN checks c ON c.session_id = st.session_id
         WHERE st.subject_id = ? AND st.confirmed = 1 AND st.topic_id != ''`
      )
      .all(subjectId) as Row[]
    for (const r of tagged) {
      const e = at(r.topic_id as string)
      if (r.verdict !== 'correct' && r.verdict !== 'incorrect') continue
      if (typeof r.answer === 'string' && r.answer.includes('"skipped":true')) continue
      e.answers += 1
      if (r.verdict === 'correct') e.right += 1
    }
    const papers = this.db
      .prepare(
        `SELECT t.topic_id, SUM(t.got) AS got, SUM(t.max) AS max FROM result_topics t
         JOIN results r ON r.id = t.result_id WHERE r.subject_id = ? GROUP BY t.topic_id`
      )
      .all(subjectId) as Row[]
    for (const r of papers) {
      const e = at(r.topic_id as string)
      e.paperGot = Number(r.got) || 0
      e.paperMax = Number(r.max) || 0
    }
    return [...out.values()]
  }

  /** Lessons confirmed as being on this topic, most recently active first. */
  taggedSessions(topicId: string): string[] {
    return (
      this.db
        .prepare(
          `SELECT s.id FROM session_topics st JOIN sessions s ON s.id = st.session_id
           WHERE st.topic_id = ? AND st.confirmed = 1 AND s.kind = 'lesson'
           ORDER BY s.updated_at DESC, s.created_at DESC`
        )
        .all(topicId) as Row[]
    ).map((r) => r.id as string)
  }

  /** Spec §5.1.7: understood when the latest confirmed lesson on it ended with its last three
   * checks right at 70% confidence or more. Internal; Part 2's gap rule uses it. */
  topicUnderstood(topicId: string): boolean {
    const latest = this.taggedSessions(topicId)[0]
    return latest ? understood(new SessionsRepo(this.db).listChecks(latest)) : false
  }
}
