import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { sessionColours } from '../../src/core/subjects/session-colours'
import { weekOf } from '../../src/core/home/week'
import { localDate } from '../../src/core/common/dates'
import { searchAll } from '../../src/main/search/search'
import { DEFAULT_LESSON_OPTIONS } from '../../src/core/lesson/lesson-options'

let db: ReturnType<typeof openDatabase>
let repo: SessionsRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
})

describe('a setup conversation is not a lesson', () => {
  it('is stored as kind setup with an empty goal and a titled name', () => {
    const s = repo.createSetup({ model: 'sonnet', language: 'ru' })
    expect(s.kind).toBe('setup')
    expect(s.goal).toBe('')
    expect(s.model).toBe('sonnet')
    expect(s.title).toBe('Знакомство')
    expect(repo.createSetup({ model: 'opus', language: 'en' }).title).toBe('Getting to know you')
  })

  it("runs at the app's default effort, as every new session does", () => {
    expect(repo.createSetup({ model: 'sonnet', language: 'en' }).effort).toBe(
      DEFAULT_LESSON_OPTIONS.effort
    )
    // The default is the one the start screen offers, once he has chosen one.
    repo.setLessonDefaults({ model: 'opus', effort: 'medium' })
    const s = repo.createSetup({ model: 'sonnet', language: 'en' })
    expect(s.effort).toBe('medium')
    expect(s.model).toBe('sonnet')
  })

  it('stays out of every lesson surface and is found by latestSetup', () => {
    expect(repo.latestSetup()).toBeNull()
    const lesson = repo.createSession('NumPy basics', 'sonnet')
    const setup = repo.createSetup({ model: 'sonnet', language: 'en' })

    expect(repo.listSessions().map((s) => s.id)).toEqual([lesson.id])
    expect(repo.listActiveSessions().map((s) => s.id)).toEqual([lesson.id])
    expect(repo.getSession(setup.id)?.kind).toBe('setup')
    expect(repo.latestSetup()?.id).toBe(setup.id)

    // sessions:colours and the graph extractor both read listSessions().
    const ids = repo.listSessions().map((s) => s.id)
    expect(Object.keys(sessionColours(ids, () => 'math'))).not.toContain(setup.id)

    // The week line counts sessions started in the week.
    const created = repo.createdBetween('2000-01-01', '2100-01-01')
    expect(created).toHaveLength(1)
    // Today on his Mac's calendar, as the app reads it: the UTC date is a day behind just after
    // midnight, and on a Sunday night that is the previous week.
    const week = weekOf(localDate(new Date(created[0].createdAt)), created, [])
    expect(week.reduce((n, d) => n + d.sessions, 0)).toBe(1)

    // Search does not offer it.
    repo.appendMessage(setup.id, 'teacher', 'needle words')
    expect(searchAll(db, 'needle').lessons).toEqual([])

    // Having only a setup session still means setup is needed.
    const fresh = openDatabase(':memory:')
    migrate(fresh)
    new SessionsRepo(fresh).createSetup({ model: 'sonnet', language: 'en' })
    expect(new ProfileRepo(fresh).needsSetup()).toBe(true)
  })
})
