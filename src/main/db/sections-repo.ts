/** Sections of his notes, slides and photos (file pipeline run 5): page ranges with a topic. */
import { transaction, type Db } from './connection'
import type { Section } from '../../core/pipeline/sections'

export interface StoredSection extends Section {
  id: number
  fileId: number
  subjectId: string | null
  ord: number
  /** A topic code from the subject's list, or '' before one is given. */
  topic: string
}

type Row = Record<string, unknown>
const toSection = (r: Row): StoredSection => ({
  id: r.id as number,
  fileId: r.file_id as number,
  subjectId: (r.subject_id as string | null) ?? null,
  ord: r.ord as number,
  title: r.title as string,
  from: r.from_page as number,
  to: r.to_page as number,
  topic: r.topic as string
})

const key = (s: { title: string; from: number }): string => `${s.from}|${s.title}`

export class SectionsRepo {
  constructor(private readonly db: Db) {}

  list(fileId: number): StoredSection[] {
    return (
      this.db
        .prepare('SELECT * FROM file_sections WHERE file_id = ? ORDER BY ord')
        .all(fileId) as Row[]
    ).map(toSection)
  }

  count(fileId: number): number {
    return (
      this.db.prepare('SELECT COUNT(*) AS n FROM file_sections WHERE file_id = ?').get(fileId) as {
        n: number
      }
    ).n
  }

  /**
   * The file's sections after a (re-)split. A section with the same first page and title keeps its
   * topic, unless the subject changed (its topic list is another one).
   */
  replace(fileId: number, subjectId: string | null, sections: Section[]): StoredSection[] {
    const old = this.list(fileId)
    const keep = new Map(
      old.filter((s) => s.subjectId === subjectId && s.topic).map((s) => [key(s), s.topic])
    )
    const insert = this.db.prepare(
      `INSERT INTO file_sections (file_id, subject_id, ord, title, from_page, to_page, topic)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM file_sections WHERE file_id = ?').run(fileId)
      sections.forEach((s, i) =>
        insert.run(fileId, subjectId, i, s.title, s.from, s.to, keep.get(key(s)) ?? '')
      )
    })
    return this.list(fileId)
  }

  /** Gives sections their topics (section id → topic code). */
  setTopics(topics: Map<number, string>): void {
    const set = this.db.prepare('UPDATE file_sections SET topic = ? WHERE id = ?')
    transaction(this.db, () => {
      for (const [id, code] of topics) set.run(code, id)
    })
  }

  /**
   * Sections for a lesson: those of the subject (or every subject when null), on any of the
   * topics, whose title has all the words of `query`. Sections with a topic first, in file order.
   */
  find(f: {
    subjectId: string | null
    topics?: string[]
    query?: string
    limit: number
  }): StoredSection[] {
    const where: string[] = []
    const args: Array<string | number> = []
    if (f.subjectId !== null) {
      where.push('subject_id = ?')
      args.push(f.subjectId)
    }
    if (f.topics?.length) {
      where.push(`topic IN (${f.topics.map(() => '?').join(', ')})`)
      args.push(...f.topics)
    }
    for (const word of (f.query ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)) {
      where.push("lower(title) LIKE ? ESCAPE '\\'")
      args.push(`%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    }
    return (
      this.db
        .prepare(
          `SELECT * FROM file_sections ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
           ORDER BY topic = '', file_id, ord LIMIT ?`
        )
        .all(...args, f.limit) as Row[]
    ).map(toSection)
  }
}
