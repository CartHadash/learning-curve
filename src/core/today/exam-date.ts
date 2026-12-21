import { liveSubjects, type StoredProfile } from '../profile/profile'
import { isRealDate } from '../common/dates'

/**
 * The May 2027 IB session: the countdown of installs made before the first-run setup existed, which
 * never asked for a date. Nobody else gets it.
 */
export const LEGACY_EXAM_DATE = '2027-05-01'

/**
 * The exam the countdown counts to: the date set in Settings; else the soonest exam still to come
 * from the setup's subjects; else, on an install from before setup, the legacy date; else none, and
 * no countdown is shown.
 */
export function examDateFor(
  set: string | null,
  stored: StoredProfile | null,
  today: string
): string | null {
  if (set) return set
  const coming = (stored ? liveSubjects(stored.profile) : [])
    .flatMap((s) =>
      s.examDate && isRealDate(s.examDate) && s.examDate >= today ? [s.examDate] : []
    )
    .sort()
  if (coming.length) return coming[0]
  return stored?.origin === 'existing' ? LEGACY_EXAM_DATE : null
}
