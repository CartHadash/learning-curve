import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { profileView } from '../../src/main/setup/profile-ipc'
import { emptyProfile } from '../../src/core/profile/profile'

describe('profile:get view', () => {
  it('is empty without a profile and lists live subjects with the earliest exam date', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const repo = new ProfileRepo(db)
    const subjects = new SubjectsRepo(db)
    expect(profileView(repo, subjects)).toMatchObject({ origin: null, ib: false, subjects: [] })
    const p = emptyProfile()
    p.programmeKind = 'ib'
    p.persona = 'quick'
    const base = { level: null, subjectId: null, goal: null, topic: null, deadlineId: null }
    p.subjects = [
      { ...base, name: 'Math', examDate: '2027-05-10' },
      { ...base, name: 'Physics', examDate: '2027-05-02' },
      { ...base, name: 'Gone', examDate: '2026-01-01', removed: true }
    ]
    repo.save(p, 'setup')
    const v = profileView(repo, subjects)
    expect(v).toMatchObject({ origin: 'setup', ib: true, examDate: '2027-05-02', persona: 'quick' })
    expect(v.subjects.map((s) => s.name)).toEqual(['Math', 'Physics'])
  })
})
