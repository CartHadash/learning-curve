import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { seedSubjects } from '../../src/main/subjects/seed'
import { emptyProfile } from '../../src/core/profile/profile'

let db: Db
beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
})

describe('seedSubjects', () => {
  it('a fresh install starts with no subjects', () => {
    const profile = new ProfileRepo(db)
    const subjects = new SubjectsRepo(db)
    profile.save(emptyProfile(), 'in-progress')
    seedSubjects(profile, subjects)
    expect(subjects.list()).toHaveLength(0)
  })

  it('an existing install is seeded', () => {
    const profile = new ProfileRepo(db)
    const subjects = new SubjectsRepo(db)
    profile.save(emptyProfile(), 'existing')
    seedSubjects(profile, subjects)
    expect(subjects.list()).toHaveLength(6)
  })
})
