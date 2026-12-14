import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'

let repo: SessionsRepo
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
})

describe('sessions remember their persona (tutor personas 2026-12-03)', () => {
  it('a new lesson stores the persona it was started with, or none', () => {
    const quick = repo.createSession('Limits', 'sonnet', 'high', 'lesson', [], { persona: 'quick' })
    expect(repo.getSession(quick.id)!.persona).toBe('quick')
    expect(repo.createSession('Limits', 'sonnet').persona).toBeNull()
  })

  it('practice stores its persona too', () => {
    const p = repo.createSession('Limits', 'sonnet', 'high', 'practice', [1], {
      persona: 'exam-coach'
    })
    expect(p.persona).toBe('exam-coach')
  })

  it('changing the persona mid-lesson is not lesson activity', () => {
    const s = repo.createSession('Limits', 'sonnet')
    const before = repo.getSession(s.id)!.updatedAt
    const after = repo.updateSession(s.id, { persona: 'exam-coach' }, { touch: false })
    expect(after.persona).toBe('exam-coach')
    expect(after.updatedAt).toBe(before)
  })
})
