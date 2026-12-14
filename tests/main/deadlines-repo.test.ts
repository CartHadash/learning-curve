import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { DeadlinesRepo } from '../../src/main/db/deadlines-repo'
import { undo37 } from './undo-37'

let db: Db
let repo: DeadlinesRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  repo = new DeadlinesRepo(db)
})

describe('DeadlinesRepo', () => {
  it('adds, lists, updates and removes his own deadlines', () => {
    const a = repo.add({ title: 'Maths IA draft', due: '2026-12-10', subjectId: 'math-aa-hl' })
    expect(repo.list()).toEqual([a])
    expect(a).toEqual({
      id: a.id,
      title: 'Maths IA draft',
      due: '2026-12-10',
      subjectId: 'math-aa-hl'
    })
    const b = repo.update(a.id, { title: 'Maths IA final', due: '2026-12-12', subjectId: null })
    expect(b).toEqual({ id: a.id, title: 'Maths IA final', due: '2026-12-12', subjectId: null })
    expect(repo.list()).toEqual([b])
    repo.remove(a.id)
    expect(repo.list()).toEqual([])
  })

  it('a database from before own deadlines gains the table', () => {
    // Undo what versions 19 and up added, so this really is a version-18 database.
    db.exec('DROP TABLE deadlines')
    db.exec('DROP TABLE idea_reviews')
    db.exec('ALTER TABLE sessions DROP COLUMN review')
    undo37(db)
    db.exec('ALTER TABLE sessions DROP COLUMN study_seconds')
    db.exec('ALTER TABLE checks DROP COLUMN code_spec')
    db.exec('ALTER TABLE practice_problems DROP COLUMN code_spec')
    for (const col of [
      'short_title',
      'style',
      'notes',
      'notes_seq',
      'context_tokens',
      'context_window'
    ])
      db.exec(`ALTER TABLE sessions DROP COLUMN ${col}`)
    db.exec('DROP TABLE lesson_sheets')
    for (const col of ['name_tried_at', 'name', 'example', 'area_id', 'tag'])
      db.exec(`ALTER TABLE propositions DROP COLUMN ${col}`)
    db.exec('DROP TABLE next_ideas')
    db.exec('DROP TABLE areas')
    db.exec('ALTER TABLE sessions DROP COLUMN archived_at')
    db.exec('ALTER TABLE sessions DROP COLUMN persona')
    for (const c of ['skill', 'facts', 'answers', 'node_id', 'shown_seq'])
      db.exec(`ALTER TABLE demos DROP COLUMN ${c}`)
    db.exec('DROP TRIGGER propositions_cue_stale')
    db.exec('ALTER TABLE propositions DROP COLUMN cue')
    db.exec('ALTER TABLE propositions DROP COLUMN cue_tried_at')
    db.exec('DROP TABLE profile')
    db.exec('DROP TABLE usage_calls')
    db.exec('DROP TABLE usage_events')
    db.exec('DROP TABLE usage_counters')
    db.exec('ALTER TABLE turn_state DROP COLUMN error_code')
    db.exec('ALTER TABLE subjects DROP COLUMN custom')
    db.exec('ALTER TABLE subjects DROP COLUMN removed')
    db.prepare('UPDATE meta SET schema_version = 18').run()
    db.prepare("INSERT INTO settings (key, value) VALUES ('today_budget', '90')").run()
    migrate(db)
    expect(repo.add({ title: 'Essay', due: '2026-12-03', subjectId: null }).title).toBe('Essay')
  })
})
