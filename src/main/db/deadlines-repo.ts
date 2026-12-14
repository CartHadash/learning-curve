import type { Db } from './connection'
import type { OwnDeadline } from '../../core/today/deadlines'
import { tMain } from '../language/i18n'

type Row = { id: number; title: string; due: string; subject_id: string | null }
const toDeadline = (r: Row): OwnDeadline => ({
  id: r.id,
  title: r.title,
  due: r.due,
  subjectId: r.subject_id
})

/** The deadlines he adds himself (Toddle's come from the calendar feed instead). */
export class DeadlinesRepo {
  constructor(private readonly db: Db) {}

  list(): OwnDeadline[] {
    return (
      this.db
        .prepare('SELECT id, title, due, subject_id FROM deadlines ORDER BY due, id')
        .all() as Row[]
    ).map(toDeadline)
  }

  add(p: { title: string; due: string; subjectId: string | null }): OwnDeadline {
    const now = new Date().toISOString()
    const r = this.db
      .prepare(
        'INSERT INTO deadlines (title, due, subject_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(p.title, p.due, p.subjectId, now, now)
    return { id: Number(r.lastInsertRowid), title: p.title, due: p.due, subjectId: p.subjectId }
  }

  update(id: number, p: { title: string; due: string; subjectId: string | null }): OwnDeadline {
    const r = this.db
      .prepare(
        'UPDATE deadlines SET title = ?, due = ?, subject_id = ?, updated_at = ? WHERE id = ?'
      )
      .run(p.title, p.due, p.subjectId, new Date().toISOString(), id)
    if (!r.changes) throw new Error(tMain('main.data.deadlines.gone'))
    return { id, ...p }
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM deadlines WHERE id = ?').run(id)
  }
}
