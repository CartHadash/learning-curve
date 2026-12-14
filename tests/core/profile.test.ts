import { describe, expect, it } from 'vitest'
import {
  emptyProfile,
  isIb,
  liveSubjects,
  mergeProfile,
  parseProfile,
  type ProfileOrigin,
  type ProgrammeKind,
  type StoredProfile
} from '../../src/core/profile/profile'

const stored = (origin: ProfileOrigin, kind: ProgrammeKind | null): StoredProfile => ({
  origin,
  profile: { ...emptyProfile(), programmeKind: kind },
  updatedAt: ''
})

describe('profile', () => {
  it('mergeProfile adds a subject and keeps its ids when it is named again', () => {
    const a = mergeProfile(emptyProfile(), { subjects: [{ name: 'Physics', level: 'HL' }] })
    a.subjects[0].subjectId = 'physics-hl'
    a.subjects[0].deadlineId = 4
    const b = mergeProfile(a, { subjects: [{ name: ' physics ', level: 'SL' }] })
    expect(b.subjects).toHaveLength(1)
    expect(b.subjects[0].level).toBe('SL')
    expect(b.subjects[0].subjectId).toBe('physics-hl')
    expect(b.subjects[0].deadlineId).toBe(4)
  })

  it('matches subject names ignoring case and inner spaces', () => {
    const a = mergeProfile(emptyProfile(), { subjects: [{ name: 'Maths  AA' }] })
    expect(mergeProfile(a, { subjects: [{ name: 'maths aa' }] }).subjects).toHaveLength(1)
  })

  it('mergeProfile marks a removed subject without forgetting it, and it can come back', () => {
    const a = mergeProfile(emptyProfile(), { subjects: [{ name: 'Art' }] })
    const b = mergeProfile(a, { subjects: [{ name: 'art', remove: true }] })
    expect(b.subjects[0].removed).toBe(true)
    expect(b.subjects).toHaveLength(1)
    expect(liveSubjects(b)).toHaveLength(0)
    const c = mergeProfile(b, { subjects: [{ name: 'Art' }] })
    expect(liveSubjects(c)).toHaveLength(1)
    expect(c.subjects[0].removed).toBeUndefined()
  })

  it('null clears a field, a missing key keeps it', () => {
    const a = mergeProfile(emptyProfile(), {
      programme: 'IB',
      stage: 'DP2',
      study: { hard: 'proofs' }
    })
    const b = mergeProfile(a, { programme: null })
    expect(b.programme).toBeNull()
    expect(b.stage).toBe('DP2')
    expect(b.study.hard).toBe('proofs')
  })

  it('merges files by fileId', () => {
    const a = mergeProfile(emptyProfile(), { files: [{ fileId: 1, subject: null }] })
    const b = mergeProfile(a, {
      files: [
        { fileId: 1, subject: 'Art' },
        { fileId: 2, subject: null }
      ]
    })
    expect(b.files).toEqual([
      { fileId: 1, subject: 'Art' },
      { fileId: 2, subject: null }
    ])
  })

  it('isIb is true for an existing install and for an IB profile only', () => {
    expect(isIb(stored('existing', 'a-level'))).toBe(true)
    expect(isIb(stored('setup', 'ib'))).toBe(true)
    expect(isIb(stored('setup', 'a-level'))).toBe(false)
    expect(isIb(null)).toBe(false)
  })

  it('parseProfile fills missing fields and refuses an unknown version', () => {
    const p = parseProfile('{"version":1,"programme":"IB"}')
    expect(p).toEqual({ ...emptyProfile(), programme: 'IB' })
    expect(() => parseProfile('{"version":2}')).toThrow()
  })
})
