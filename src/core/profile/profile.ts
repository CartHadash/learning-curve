import type { Topic } from '../home/topics'
import type { Language } from '../../shared/i18n'

export const PROGRAMME_KINDS = [
  'ib',
  'a-level',
  'ap',
  'university',
  'school-other',
  'self-study'
] as const
export type ProgrammeKind = (typeof PROGRAMME_KINDS)[number]
export type ProfileOrigin = 'in-progress' | 'setup' | 'skipped' | 'existing'

export interface ProfileSubject {
  name: string
  level: string | null
  subjectId: string | null
  /** YYYY-MM-DD */
  examDate: string | null
  goal: string | null
  topic: Topic | null
  deadlineId: number | null
  removed?: true
}

export interface Profile {
  version: 1
  programme: string | null
  programmeKind: ProgrammeKind | null
  stage: string | null
  subjects: ProfileSubject[]
  goals: string | null
  study: { hoursPerWeek: number | null; hard: string | null; explanations: string | null }
  persona: string | null
  language: Language | null
  summary: string | null
  files: Array<{ fileId: number; subject: string | null }>
}

/** What the `note_profile` tool hands over: every field optional, `null` clears a scalar. */
export interface ProfilePatch {
  programme?: string | null
  programmeKind?: ProgrammeKind | null
  stage?: string | null
  subjects?: Array<{
    name: string
    level?: string | null
    examDate?: string | null
    goal?: string | null
    topic?: Topic | null
    remove?: boolean
  }>
  goals?: string | null
  study?: { hoursPerWeek?: number | null; hard?: string | null; explanations?: string | null }
  persona?: string | null
  language?: Language | null
  summary?: string | null
  files?: Array<{ fileId: number; subject: string | null }>
}

export interface StoredProfile {
  origin: ProfileOrigin
  profile: Profile
  updatedAt: string
}

export function emptyProfile(): Profile {
  return {
    version: 1,
    programme: null,
    programmeKind: null,
    stage: null,
    subjects: [],
    goals: null,
    study: { hoursPerWeek: null, hard: null, explanations: null },
    persona: null,
    language: null,
    summary: null,
    files: []
  }
}

const key = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase()

export function mergeProfile(p: Profile, patch: ProfilePatch): Profile {
  const out: Profile = { ...p, study: { ...p.study } }
  for (const f of [
    'programme',
    'programmeKind',
    'stage',
    'goals',
    'persona',
    'language',
    'summary'
  ] as const) {
    if (patch[f] !== undefined) (out as unknown as Record<string, unknown>)[f] = patch[f]
  }
  if (patch.study) {
    for (const f of ['hoursPerWeek', 'hard', 'explanations'] as const) {
      if (patch.study[f] !== undefined) (out.study as Record<string, unknown>)[f] = patch.study[f]
    }
  }
  const subjects = p.subjects.map((s) => ({ ...s }))
  for (const sp of patch.subjects ?? []) {
    const k = key(sp.name)
    const at = subjects.findIndex((s) => key(s.name) === k)
    if (at === -1) {
      if (sp.remove) continue
      subjects.push({
        name: sp.name.trim().replace(/\s+/g, ' '),
        level: sp.level ?? null,
        subjectId: null,
        examDate: sp.examDate ?? null,
        goal: sp.goal ?? null,
        topic: sp.topic ?? null,
        deadlineId: null
      })
      continue
    }
    const s = subjects[at]
    if (sp.level !== undefined) s.level = sp.level
    if (sp.examDate !== undefined) s.examDate = sp.examDate
    if (sp.goal !== undefined) s.goal = sp.goal
    if (sp.topic !== undefined) s.topic = sp.topic
    if (sp.remove) s.removed = true
    else delete s.removed
  }
  out.subjects = subjects
  const files = p.files.map((f) => ({ ...f }))
  for (const f of patch.files ?? []) {
    const at = files.findIndex((x) => x.fileId === f.fileId)
    if (at === -1) files.push({ ...f })
    else files[at] = { ...f }
  }
  out.files = files
  return out
}

export function liveSubjects(p: Profile): ProfileSubject[] {
  return p.subjects.filter((s) => !s.removed)
}

export function isIb(stored: StoredProfile | null): boolean {
  return !!stored && (stored.origin === 'existing' || stored.profile.programmeKind === 'ib')
}

export function parseProfile(json: string): Profile {
  const raw = JSON.parse(json) as Partial<Profile> & { version?: number }
  if (raw.version !== 1) throw new Error(`Unknown profile version: ${String(raw.version)}`)
  const base = emptyProfile()
  return { ...base, ...raw, study: { ...base.study, ...(raw.study ?? {}) } } as Profile
}
