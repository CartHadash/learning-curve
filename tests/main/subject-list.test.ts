import { describe, expect, it, vi } from 'vitest'
import { addSubject, removeSubject } from '../../src/main/subjects/subject-list'
import { emptyProfile, type StoredProfile } from '../../src/core/profile/profile'
import type { Subject } from '../../src/core/subjects/types'

const row = (id: string, name: string, level = ''): Subject & { removed: boolean } => ({
  id,
  name,
  short: name,
  level: level as Subject['level'],
  colour: '#A78BFA',
  pdfName: null,
  grading: 'none',
  position: 0,
  draft: false,
  track: false,
  removed: false
})

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- the mocks' own types
function deps(stored: StoredProfile | null, rows: Array<Subject & { removed: boolean }> = []) {
  let saved = stored
  const d = {
    profiles: {
      get: () => saved,
      save: vi.fn((profile, origin) => (saved = { profile, origin, updatedAt: '' }))
    },
    subjects: {
      subjects: () => rows.filter((r) => !r.removed),
      listAll: () => rows,
      create: vi.fn((s: { id: string; name: string }) => void rows.push(row(s.id, s.name))),
      setRemoved: vi.fn()
    },
    // Stands in for the profile's apply step: every subject without a row gets one.
    apply: vi.fn(() => {
      for (const s of saved?.profile.subjects ?? []) s.subjectId ??= `made-${s.name}`
    }),
    draft: vi.fn()
  }
  return d
}

describe('adding a subject from the Subjects page', () => {
  it('goes through the profile when there is one, and applies it', () => {
    const d = deps({ profile: emptyProfile(), origin: 'setup', updatedAt: '' })
    expect(addSubject(d, '  Economics ', 'HL')).toBe('made-Economics')
    expect(d.profiles.get()?.profile.subjects[0]).toMatchObject({ name: 'Economics', level: 'HL' })
    expect(d.apply).toHaveBeenCalledOnce()
    expect(d.subjects.create).not.toHaveBeenCalled()
  })

  it('makes the row itself and queues a topic draft when there is no profile', () => {
    const d = deps(null)
    const id = addSubject(d, 'Economics', null)
    expect(d.subjects.create).toHaveBeenCalledWith(expect.objectContaining({ id, draft: true }))
    expect(d.draft).toHaveBeenCalledWith(id)
  })

  it('refuses a subject he already has', () => {
    const d = deps(null, [row('eco', 'Economics', 'HL')])
    expect(() => addSubject(d, 'economics', 'hl')).toThrow()
  })
})

describe('removing a subject', () => {
  it('marks it removed in the profile too, so applying never brings it back', () => {
    const profile = emptyProfile()
    profile.subjects.push({
      name: 'Economics',
      level: null,
      subjectId: 'eco',
      examDate: null,
      goal: null,
      topic: null,
      deadlineId: null
    })
    const d = deps({ profile, origin: 'setup', updatedAt: '' })
    removeSubject(d, 'eco')
    expect(d.profiles.get()?.profile.subjects[0].removed).toBe(true)
    expect(d.subjects.setRemoved).toHaveBeenCalledWith('eco', true)
  })
})
