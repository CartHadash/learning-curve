import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { searchAll } from '../../src/main/search/search'
import type { Db } from '../../src/main/db/connection'

// Made-up lessons, ideas and files.
let db: Db
beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  const repo = new SessionsRepo(db)
  const a = repo.createSession('Hey, I want to learn numpy and pandas for my course.', 'sonnet')
  repo.updateSession(a.id, { shortTitle: 'NumPy & pandas for ML' })
  repo.appendMessage(a.id, 'teacher', 'groupby with transform keeps one row per passenger.')
  const b = repo.createSession('Vectors and planes', 'sonnet')
  repo.appendMessage(b.id, 'teacher', 'The normal of 2x - y + 3z = 5 is (2, -1, 3); 100% sure.')
  db.prepare(
    "INSERT INTO propositions (text, norm, created_at, updated_at) VALUES ('transform returns one value per row', 'transform returns one value per row', '', '')"
  ).run()
  db.prepare(
    "INSERT INTO library_files (folder, path, size, mtime_ms, status) VALUES ('/x', '/x/ML course/pandas_groupby.ipynb', 1, 1, 'ready')"
  ).run()
})

describe('searchAll', () => {
  it('finds lessons by name and by what was said, ideas and files, in groups', () => {
    const r = searchAll(db, 'transform')
    expect(r.lessons.map((l) => l.title)).toEqual(['NumPy & pandas for ML'])
    expect(r.lessons[0].snippet).toMatch(/transform/)
    expect(r.ideas.map((i) => i.text)).toEqual(['transform returns one value per row'])
    expect(searchAll(db, 'groupby').files.map((f) => f.name)).toEqual(['pandas_groupby.ipynb'])
    expect(searchAll(db, 'pandas').lessons[0].title).toBe('NumPy & pandas for ML')
  })

  it('returns nothing for an empty query and treats % and _ as plain characters', () => {
    expect(searchAll(db, '   ')).toEqual({ lessons: [], ideas: [], files: [] })
    expect(searchAll(db, '100%').lessons.map((l) => l.title)).toEqual(['Vectors and planes'])
    expect(searchAll(db, '%').lessons).toHaveLength(1)
    expect(searchAll(db, 'it\'s "quoted"')).toEqual({ lessons: [], ideas: [], files: [] })
  })
})
