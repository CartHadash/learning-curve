import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { undo49 } from './undo-49'

/** A database as version 48 left it, with one lesson made before projects existed. */
function v48WithLesson(): { db: ReturnType<typeof openDatabase>; id: string } {
  const db = openDatabase(':memory:')
  migrate(db)
  undo49(db)
  db.prepare('UPDATE meta SET schema_version = 48').run()
  const id = new SessionsRepo(db).createSession('Made-up goal', 'sonnet').id
  return { db, id }
}

describe('migration 49', () => {
  it('adds the project columns with their defaults to an existing v48 database', () => {
    const { db, id } = v48WithLesson()
    migrate(db)
    const row = db
      .prepare('SELECT is_project, scope, done_card, project_offer FROM sessions WHERE id = ?')
      .get(id)
    expect(row).toEqual({ is_project: 0, scope: null, done_card: null, project_offer: 'none' })
    const tables = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'project_%'")
        .all() as Array<{ name: string }>
    ).map((r) => r.name)
    expect(tables.sort()).toEqual(['project_files', 'project_tests'])
  })

  it('an old lesson reads as not a project, with no card, scope or offer', () => {
    const { db, id } = v48WithLesson()
    migrate(db)
    expect(new SessionsRepo(db).getSession(id)).toMatchObject({
      kind: 'lesson',
      isProject: false,
      doneCard: null,
      scope: null,
      projectOffer: 'none'
    })
  })

  it('a project test must use a known match and source', () => {
    const { db, id } = v48WithLesson()
    migrate(db)
    const add = (match: string, source: string): unknown =>
      db
        .prepare(
          `INSERT INTO project_tests (owner_kind, owner_id, name, input, expected, match, source)
           VALUES ('lesson', ?, 't', '', '', ?, ?)`
        )
        .run(id, match, source)
    expect(() => add('exact', 'tutor')).not.toThrow()
    expect(() => add('regex', 'tutor')).toThrow()
    expect(() => add('contains', 'someone')).toThrow()
  })
})
