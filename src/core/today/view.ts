import type { DeadlineRow } from './deadlines'
import type { Rec } from './recommend'

/** What the Today panel shows. */
export interface TodayView {
  date: string
  /** The exam the countdown counts to, or null when there is none to count to (exam-date.ts). */
  examDate: string | null
  /** He set the exam date himself in Settings. */
  examDateSet?: boolean
  daysLeft: number | null
  /** Due within the next two weeks (holidays and hidden ones left out). */
  deadlines: DeadlineRow[]
  /** At most three suggestions. */
  plan: Rec[]
  mistakes: Array<{ pattern: string; label: string; count: number }>
  toddle: { connected: boolean; error: string | null; fetchedAt: string | null }
}
