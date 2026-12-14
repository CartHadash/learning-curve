/**
 * Turns the learner profile into the app's real things (first-run setup design 2026-12-04, §5):
 * subjects, exam deadlines, the default tutor persona and the start screen's question topics.
 * Synchronous and idempotent: applying twice changes nothing, and a correction (a new level, a
 * moved date, a removed subject) updates what is already there instead of adding a copy.
 */
import type { ProfileRepo } from '../db/profile-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { DeadlinesRepo } from '../db/deadlines-repo'
import type { PersonaLibrary } from '../engine/personas'
import { liveSubjects, type Profile, type ProfileSubject } from '../../core/profile/profile'
import { nextColour } from '../../core/subjects/colours'
import { matchTemplate, subjectIdFor } from '../../core/subjects/templates'
import type { CatalogSubject } from '../../core/subjects/catalog'
import type { Topic } from '../../core/home/topics'
import { makeI18n } from '../../shared/i18n'
import { tMain } from '../language/i18n'
import { writeAppearance } from '../home/home-ipc'

export interface ApplyDeps {
  profiles: Pick<ProfileRepo, 'get' | 'save'>
  subjects: Pick<
    SubjectsRepo,
    'create' | 'update' | 'setRemoved' | 'listAll' | 'subject' | 'seedOne'
  >
  deadlines: Pick<DeadlinesRepo, 'add' | 'update' | 'remove' | 'list'>
  personas: Pick<PersonaLibrary, 'get' | 'setDefault'>
  settings: { get(key: string): string | null; set(key: string, value: string | null): void }
  catalog: readonly CatalogSubject[]
}

/** A short label for compact places: the name itself when it is brief, else its initials. */
export function shortFor(name: string): string {
  const n = name.trim()
  if (n.length <= 12) return n
  const words = n.split(/\s+/).filter(Boolean)
  const initials = words.length > 1 ? words.map((w) => [...w][0].toUpperCase()).join('') : n
  return initials.slice(0, 12)
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export function applyProfile(deps: ApplyDeps): {
  drafts: Array<{ subjectId: string; fileId: number | null }>
} {
  const { subjects, deadlines } = deps
  const stored = deps.profiles.get()
  if (!stored) return { drafts: [] }
  const before = JSON.stringify(stored.profile)
  const profile: Profile = JSON.parse(before) as Profile
  const drafts: Array<{ subjectId: string; fileId: number | null }> = []

  const t = profile.language ? makeI18n(profile.language).t : tMain
  const examTitle = (name: string): string =>
    t('main.engine.setup.exam_title', { subject: name }) as string

  const dropDeadline = (s: ProfileSubject): void => {
    if (s.deadlineId !== null) deadlines.remove(s.deadlineId)
    s.deadlineId = null
  }

  // Ids and colours already taken, kept up to date as new subjects arrive. Rows he removed count
  // too: one of them can come back, and a new row with a removed row's id could not be made.
  const all = subjects.listAll()
  const ids = new Set(all.map((r) => r.id))
  const colours = all.map((r) => r.colour)

  for (const s of profile.subjects) {
    if (s.removed) {
      if (s.subjectId) subjects.setRemoved(s.subjectId, true)
      dropDeadline(s)
      continue
    }
    // A catalogue row keeps its own name; he only changes its level, and then it is another
    // subject (HL to SL): the old row goes, and the normal path below finds or makes the new one.
    if (s.subjectId && deps.catalog.some((c) => c.id === s.subjectId)) {
      const row = subjects.subject(s.subjectId)
      if (row && s.level !== null && !same(s.level, row.level)) {
        subjects.setRemoved(s.subjectId, true)
        dropDeadline(s)
        s.subjectId = null
      }
    }
    if (!s.subjectId) {
      const tpl = matchTemplate(profile.programmeKind, s, deps.catalog)
      if (tpl) {
        if (subjects.subject(tpl.id)) subjects.setRemoved(tpl.id, false)
        else subjects.seedOne(tpl)
        s.subjectId = tpl.id
        ids.add(tpl.id)
        colours.push(tpl.colour)
      } else {
        const id = subjectIdFor(s.name, s.level, ids)
        const colour = nextColour(colours)
        subjects.create({
          id,
          name: s.name,
          short: shortFor(s.name),
          level: s.level ?? '',
          colour,
          grading: 'none',
          draft: true
        })
        s.subjectId = id
        ids.add(id)
        colours.push(colour)
        const file = profile.files.find((f) => f.subject !== null && same(f.subject, s.name))
        drafts.push({ subjectId: id, fileId: file?.fileId ?? null })
      }
    } else {
      // A subject kept again after he removed it: its own row comes back.
      if (all.some((r) => r.id === s.subjectId && r.removed))
        subjects.setRemoved(s.subjectId, false)
      const row = subjects.subject(s.subjectId)
      if (row && !deps.catalog.some((c) => c.id === row.id)) {
        const patch: { level?: string; name?: string } = {}
        if (s.level !== null && !same(s.level, row.level)) patch.level = s.level
        if (s.name !== row.name) patch.name = s.name
        if (patch.level !== undefined || patch.name !== undefined)
          subjects.update(s.subjectId, patch)
      }
    }

    if (s.examDate) {
      const want = { title: examTitle(s.name), due: s.examDate, subjectId: s.subjectId }
      const have = s.deadlineId !== null && deadlines.list().some((d) => d.id === s.deadlineId)
      if (have) deadlines.update(s.deadlineId!, want)
      else s.deadlineId = deadlines.add(want).id
    } else dropDeadline(s)
  }

  if (profile.persona && deps.personas.get(profile.persona))
    deps.personas.setDefault(profile.persona)

  const topics = [
    ...new Set(
      liveSubjects(profile)
        .map((s) => s.topic)
        .filter((x): x is Topic => x !== null)
    )
  ]
  // Only a profile that names topics sets them: a choice he made himself is never wiped.
  if (topics.length) writeAppearance(deps.settings, { topics })

  if (JSON.stringify(profile) !== before) deps.profiles.save(profile, stored.origin)
  return { drafts }
}
