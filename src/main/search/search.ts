/**
 * ⌘K search (study tools design §2): lessons by name and by what was said in them, graph ideas
 * and Library files by name. Plain LIKE matching, with % and _ escaped so they mean themselves.
 */
import { basename } from 'node:path'
import type { Db } from '../db/connection'
import type { SearchResults } from '../../shared/ipc'
import { displayTitle } from '../../core/lesson/lesson-name'

const PER_GROUP = 8

const like = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

/** About 90 characters of text around the first match. */
function snippet(text: string, q: string): string {
  const flat = text.replace(/\s+/g, ' ')
  const at = flat.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return flat.slice(0, 90)
  const from = Math.max(0, at - 30)
  return `${from > 0 ? '…' : ''}${flat.slice(from, from + 90)}${from + 90 < flat.length ? '…' : ''}`
}

export function searchAll(db: Db, query: string): SearchResults {
  const q = query.trim()
  if (!q) return { lessons: [], ideas: [], files: [] }
  const pattern = like(q)

  const lessonRows = db
    .prepare(
      `SELECT s.id, s.title, s.short_title,
         (SELECT m.markdown FROM messages m
           WHERE m.session_id = s.id AND m.markdown LIKE ? ESCAPE '\\'
           ORDER BY m.seq DESC LIMIT 1) AS hit
       FROM sessions s
       WHERE s.kind != 'setup'
         AND (s.title LIKE ? ESCAPE '\\' OR s.short_title LIKE ? ESCAPE '\\' OR hit IS NOT NULL)
       ORDER BY s.updated_at DESC LIMIT ?`
    )
    .all(pattern, pattern, pattern, PER_GROUP) as Array<{
    id: string
    title: string
    short_title: string | null
    hit: string | null
  }>
  const lessons = lessonRows.map((r) => ({
    id: r.id,
    title: displayTitle({ title: r.title, shortTitle: r.short_title }),
    snippet: r.hit ? snippet(r.hit, q) : null
  }))

  const ideas = db
    .prepare(
      `SELECT id, text FROM propositions WHERE text LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT ?`
    )
    .all(pattern, PER_GROUP) as Array<{ id: number; text: string }>

  // File names only: the path's last part, so a folder called "pandas" doesn't match every file.
  const files = (
    db
      .prepare(`SELECT id, path, folder FROM library_files WHERE path LIKE ? ESCAPE '\\' LIMIT 200`)
      .all(pattern) as Array<{ id: number; path: string; folder: string }>
  )
    .map((f) => ({ id: f.id, name: basename(f.path), path: f.path }))
    .filter((f) => f.name.toLowerCase().includes(q.toLowerCase()))
    .slice(0, PER_GROUP)

  return { lessons, ideas, files }
}
