import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { emptyProfile } from '../../src/core/profile/profile'
import { undo37 } from './undo-37'

let db: Db

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
})

/** Undo version 28, so the database really is at version 27. */
function backTo27(): void {
  for (const c of ['skill', 'facts', 'answers', 'node_id', 'shown_seq'])
    db.exec(`ALTER TABLE demos DROP COLUMN ${c}`)
  db.exec('DROP TRIGGER propositions_cue_stale')
  undo37(db)
  db.exec('ALTER TABLE sessions DROP COLUMN study_seconds')
  db.exec('ALTER TABLE propositions DROP COLUMN cue')
  db.exec('ALTER TABLE propositions DROP COLUMN cue_tried_at')
  db.exec('DROP TABLE profile')
  db.exec('DROP TABLE usage_calls')
  db.exec('DROP TABLE usage_events')
  db.exec('DROP TABLE usage_counters')
  db.exec('ALTER TABLE turn_state DROP COLUMN error_code')
  db.exec('ALTER TABLE subjects DROP COLUMN custom')
  db.exec('ALTER TABLE subjects DROP COLUMN removed')
  db.prepare('UPDATE meta SET schema_version = 27').run()
}

const addSession = (kind: string): void => {
  db.prepare(
    `INSERT INTO sessions (id, title, goal, phase, model, created_at, updated_at, kind)
     VALUES (?, 't', 'g', 'teaching', 'm', 'n', 'n', ?)`
  ).run(`s-${kind}`, kind)
}

describe('ProfileRepo and migration 28', () => {
  it('marks a database with lessons as existing', () => {
    backTo27()
    addSession('lesson')
    migrate(db)
    const repo = new ProfileRepo(db)
    const s = repo.get()
    expect(s?.origin).toBe('existing')
    expect(s?.profile.programmeKind).toBe('ib')
    expect(s?.profile.programme).toBe('IB Diploma')
    expect(repo.needsSetup()).toBe(false)
  })

  it('marks a database with a deadline as existing', () => {
    backTo27()
    db.prepare(
      "INSERT INTO deadlines (title, due, subject_id, created_at, updated_at) VALUES ('d', '2026-12-10', NULL, 'n', 'n')"
    ).run()
    migrate(db)
    expect(new ProfileRepo(db).get()?.origin).toBe('existing')
  })

  it('marks a database with an edited topic as existing', () => {
    backTo27()
    db.prepare(
      "INSERT INTO subjects (id, name, short, level, colour, grading, position) VALUES ('s', 'S', 'S', 'HL', '#000', '{}', 0)"
    ).run()
    db.prepare(
      "INSERT INTO topics (id, subject_id, area, area_name, code, name, position, edited) VALUES ('t', 's', 'a', 'A', '1', 'T', 0, 1)"
    ).run()
    migrate(db)
    expect(new ProfileRepo(db).get()?.origin).toBe('existing')
  })

  it('a fresh database has no profile and needs setup', () => {
    const repo = new ProfileRepo(db)
    expect(repo.get()).toBeNull()
    expect(repo.needsSetup()).toBe(true)
  })

  it('an in-progress profile still needs setup; skipped does not', () => {
    const repo = new ProfileRepo(db)
    repo.save(emptyProfile(), 'in-progress')
    expect(repo.needsSetup()).toBe(true)
    const saved = repo.save({ ...emptyProfile(), programme: 'A-levels' }, 'skipped')
    expect(repo.needsSetup()).toBe(false)
    expect(repo.get()).toEqual(saved)
  })

  it('a database with lessons never needs setup, even without a row', () => {
    addSession('practice')
    expect(new ProfileRepo(db).needsSetup()).toBe(false)
  })

  it('a session of another kind does not count as a lesson', () => {
    addSession('setup')
    expect(new ProfileRepo(db).needsSetup()).toBe(true)
  })
})
