import { CATALOG } from '../../core/subjects/catalog'
import type { ProfileRepo } from '../db/profile-repo'
import type { SubjectsRepo } from '../db/subjects-repo'

/** Only an existing install gets his built-in subjects; a new one starts empty and builds its own
 * in the setup (first-run setup design 2026-12-04 §5). */
export function seedSubjects(profile: ProfileRepo, subjects: SubjectsRepo): void {
  if (profile.get()?.origin === 'existing') subjects.seed(CATALOG)
}
