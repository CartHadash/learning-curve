import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { dbSettings, startLanguage } from '../../src/main/language/language-start'
import { setMainI18n, tMain } from '../../src/main/language/i18n'
import { makeI18n } from '../../src/shared/i18n'

afterEach(() => setMainI18n(makeI18n('en')))

function freshDb(): ReturnType<typeof openDatabase> {
  const db = openDatabase(':memory:')
  migrate(db)
  return db
}

describe('dbSettings', () => {
  it('reads, writes and clears a setting', () => {
    const s = dbSettings(freshDb())
    expect(s.get('language')).toBeNull()
    s.set('language', 'ru')
    expect(s.get('language')).toBe('ru')
    s.set('language', 'en')
    expect(s.get('language')).toBe('en')
    s.set('language', null)
    expect(s.get('language')).toBeNull()
  })
})

describe('startLanguage', () => {
  it('switches main-process text to his stored language straight away', () => {
    const db = freshDb()
    dbSettings(db).set('language', 'ru')
    const state = startLanguage(db, 'en-GB')
    expect(state.get()).toBe('ru')
    expect(tMain('common.cancel')).toBe('Отмена')
  })

  it('so the note for a run cut off by the last quit is written in his language', () => {
    const db = freshDb()
    dbSettings(db).set('language', 'ru')
    db.prepare(
      "INSERT INTO graph_runs (kind, source_id, status, added, reused, ran_at) VALUES ('session', 's1', 'running', 0, 0, ?)"
    ).run(new Date().toISOString())
    startLanguage(db, 'en-GB')
    const graph = new GraphRepo(db)
    graph.failInterruptedRuns()
    expect(graph.getRun('session', 's1')?.error).toBe(
      makeI18n('ru').t('main.data.graph.run_cut_off')
    )
  })
})
