/** IPC for the learner profile: a read-only view the screens use (first-run setup 2026-12-04). */
import { ipcMain } from 'electron'
import type { Channel, ProfileView, Req, Res } from '../../shared/ipc'
import type { ProfileRepo } from '../db/profile-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import { isIb, liveSubjects } from '../../core/profile/profile'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function profileView(profile: ProfileRepo, subjects: SubjectsRepo): ProfileView {
  const stored = profile.get()
  const live = stored ? liveSubjects(stored.profile) : []
  const dates = live.flatMap((s) => (s.examDate ? [s.examDate] : [])).sort()
  return {
    origin: stored?.origin ?? null,
    programmeKind: stored?.profile.programmeKind ?? null,
    ib: isIb(stored),
    subjects: live.map((s) => ({
      name: s.name,
      level: s.level,
      subjectId: s.subjectId,
      colour: s.subjectId ? (subjects.subject(s.subjectId)?.colour ?? null) : null
    })),
    examDate: dates[0] ?? null,
    persona: stored?.profile.persona ?? null
  }
}

export function registerProfileHandlers(deps: {
  profile: ProfileRepo
  subjects: SubjectsRepo
}): void {
  handle('profile:get', () => profileView(deps.profile, deps.subjects))
}
