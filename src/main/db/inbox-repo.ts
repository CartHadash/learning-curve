import type { Db } from './connection'

import type { InboxItem, InboxStatus } from '../../core/inbox/types'
import { tMain } from '../language/i18n'

export type { InboxItem, InboxStatus }
type Row = Record<string, unknown>

const STATUSES: InboxStatus[] = ['new', 'used', 'filed', 'dismissed']

/** The inbox: items made from photos and PDFs sent to his Telegram bot. */
export class InboxRepo {
  constructor(private readonly db: Db) {}

  /** New photo items, with when their last photo arrived, so later photos can join them. */
  openPhotoItems(): Array<{ id: number; folder: string; lastAt: number }> {
    return (
      this.db
        .prepare(
          `SELECT i.id, i.folder, MAX(f.added_at) AS last_at FROM inbox_items i
           JOIN inbox_files f ON f.item_id = i.id
           WHERE i.status = 'new' AND i.kind = 'photos' GROUP BY i.id ORDER BY i.id`
        )
        .all() as Row[]
    ).map((r) => ({ id: r.id as number, folder: r.folder as string, lastAt: r.last_at as number }))
  }

  /** Adds files to an item (or a new one when itemId is null); returns the item's id. */
  addFiles(
    itemId: number | null,
    g: { folder: string; kind: 'photos' | 'pdf'; subjectId: string | null; note?: string | null },
    files: Array<{ path: string; upload: string | null; at: number }>
  ): number {
    const now = Date.now()
    let id = itemId
    if (id === null) {
      id = (
        this.db
          .prepare(
            `INSERT INTO inbox_items (folder, kind, subject_id, note, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'new', ?, ?) RETURNING id`
          )
          .get(g.folder, g.kind, g.subjectId, g.note ?? null, now, now) as { id: number }
      ).id
    } else this.db.prepare('UPDATE inbox_items SET updated_at = ? WHERE id = ?').run(now, id)
    const ins = this.db.prepare(
      'INSERT INTO inbox_files (item_id, path, upload, added_at) VALUES (?, ?, ?, ?)'
    )
    for (const f of files) ins.run(id, f.path, f.upload, f.at)
    return id
  }

  /** Whether a file is one of the inbox's own (a photo or PDF it brought in). */
  hasFile(path: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM inbox_files WHERE path = ? LIMIT 1').get(path)
  }

  get(id: number): InboxItem | null {
    const r = this.db.prepare('SELECT * FROM inbox_items WHERE id = ?').get(id) as Row | undefined
    return r ? this.toItem(r) : null
  }

  /** New items, or every item, newest first. */
  list(which: 'new' | 'all' = 'new'): InboxItem[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM inbox_items ${which === 'new' ? "WHERE status = 'new'" : ''}
         ORDER BY updated_at DESC, id DESC LIMIT 200`
      )
      .all() as Row[]
    return rows.map((r) => this.toItem(r))
  }

  setStatus(id: number, status: InboxStatus): void {
    if (!STATUSES.includes(status)) throw new Error(tMain('main.data.inbox.unknown_status'))
    this.db
      .prepare('UPDATE inbox_items SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, Date.now(), id)
  }

  setSubject(id: number, subjectId: string | null): void {
    this.db.prepare('UPDATE inbox_items SET subject_id = ? WHERE id = ?').run(subjectId, id)
  }

  setNote(id: number, note: string | null): void {
    this.db.prepare('UPDATE inbox_items SET note = ? WHERE id = ?').run(note, id)
  }

  countNew(): number {
    return (
      this.db.prepare("SELECT COUNT(*) AS n FROM inbox_items WHERE status = 'new'").get() as {
        n: number
      }
    ).n
  }

  private toItem(r: Row): InboxItem {
    const files = (
      this.db
        .prepare('SELECT * FROM inbox_files WHERE item_id = ? ORDER BY added_at, rowid')
        .all(r.id as number) as Row[]
    ).map((f) => ({
      path: f.path as string,
      upload: (f.upload as string | null) ?? null,
      addedAt: f.added_at as number
    }))
    return {
      id: r.id as number,
      folder: r.folder as string,
      kind: r.kind as InboxItem['kind'],
      subjectId: (r.subject_id as string | null) ?? null,
      status: r.status as InboxStatus,
      createdAt: r.created_at as number,
      note: (r.note as string | null) ?? null,
      files
    }
  }
}
