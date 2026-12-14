import type { Db } from './connection'
import {
  parseProfile,
  type Profile,
  type ProfileOrigin,
  type StoredProfile
} from '../../core/profile/profile'

type Row = { origin: ProfileOrigin; data: string; updated_at: string }

/** The one-row learner profile (first-run setup design 2026-12-04). */
export class ProfileRepo {
  constructor(private readonly db: Db) {}

  get(): StoredProfile | null {
    const r = this.db.prepare('SELECT origin, data, updated_at FROM profile WHERE id = 1').get() as
      Row | undefined
    return r ? { origin: r.origin, profile: parseProfile(r.data), updatedAt: r.updated_at } : null
  }

  save(profile: Profile, origin: ProfileOrigin): StoredProfile {
    const now = new Date().toISOString()
    this.db
      .prepare(
        `INSERT INTO profile (id, origin, data, updated_at) VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET origin = excluded.origin, data = excluded.data,
           updated_at = excluded.updated_at`
      )
      .run(origin, JSON.stringify(profile), now)
    return { origin, profile, updatedAt: now }
  }

  /** True until he has set up, skipped, or is simply an existing user with lessons. */
  needsSetup(): boolean {
    const stored = this.get()
    if (stored && stored.origin !== 'in-progress') return false
    const lesson = this.db
      .prepare("SELECT 1 FROM sessions WHERE kind IN ('lesson', 'practice') LIMIT 1")
      .get()
    return !lesson
  }
}
