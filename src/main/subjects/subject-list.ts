/**
 * Adding and removing a subject from the Subjects page (run 6, 2026-12-13). A subject goes
 * through the learner profile when there is one, so setup, the tutor and the page agree; the
 * profile's own apply step then makes or hides the real row and queues a topic-list draft.
 */
import type { ProfileRepo } from '../db/profile-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import { nextColour } from '../../core/subjects/colours'
import { subjectIdFor } from '../../core/subjects/templates'
import { shortFor } from '../setup/apply-profile'
import { tMain } from '../language/i18n'

export interface SubjectListDeps {
  profiles: Pick<ProfileRepo, 'get' | 'save'>
  subjects: Pick<SubjectsRepo, 'subjects' | 'listAll' | 'create' | 'setRemoved'>
  /** Applies the stored profile (subjects, deadlines) and tells the screens. */
  apply: () => void
  /** Queues a background topic-list draft for a subject no template covers. */
  draft: (subjectId: string) => void
  /** Drafts a list that never came again, and says whether it came this time. */
  redraft?: (subjectId: string) => Promise<'drafted' | 'failed'>
}

const same = (a: string | null, b: string | null): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

export function addSubject(
  deps: SubjectListDeps,
  rawName: string,
  rawLevel: string | null
): string {
  const name = rawName.trim().slice(0, 80)
  const level = rawLevel?.trim().slice(0, 20) || null
  if (!name) throw new Error(tMain('main.data.subjects.missing_name'))
  if (deps.subjects.subjects().some((s) => !s.track && same(s.name, name) && same(s.level, level)))
    throw new Error(tMain('main.data.subjects.already_have'))
  const stored = deps.profiles.get()
  if (stored && stored.origin !== 'in-progress') {
    const profile = stored.profile
    const old = profile.subjects.find((s) => same(s.name, name) && same(s.level, level))
    if (old) delete old.removed
    else
      profile.subjects.push({
        name,
        level,
        subjectId: null,
        examDate: null,
        goal: null,
        topic: null,
        deadlineId: null
      })
    deps.profiles.save(profile, stored.origin)
    deps.apply()
    const made = deps.profiles
      .get()
      ?.profile.subjects.find((s) => same(s.name, name) && same(s.level, level))
    if (made?.subjectId) return made.subjectId
    throw new Error(tMain('main.data.subjects.not_added'))
  }
  const all = deps.subjects.listAll()
  const id = subjectIdFor(name, level, new Set(all.map((r) => r.id)))
  deps.subjects.create({
    id,
    name,
    short: shortFor(name),
    level: level ?? '',
    colour: nextColour(all.map((r) => r.colour)),
    grading: 'none',
    draft: true
  })
  deps.draft(id)
  return id
}

/** Hides a subject. Its lessons, marks and topics stay stored. */
export function removeSubject(deps: SubjectListDeps, id: string): void {
  const stored = deps.profiles.get()
  const mine = stored?.profile.subjects.find((s) => s.subjectId === id && !s.removed)
  if (stored && mine) {
    mine.removed = true
    deps.profiles.save(stored.profile, stored.origin)
    deps.apply()
  }
  deps.subjects.setRemoved(id, true)
}
