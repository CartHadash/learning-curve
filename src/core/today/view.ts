import type { DeadlineRow } from './deadlines'
import type { Rec } from './recommend'

/** What the Today panel shows. */
export interface TodayView {
  date: string
  examDate: string
  daysLeft: number
  /** Due within the next two weeks (holidays and hidden ones left out). */
  deadlines: DeadlineRow[]
  /** At most three suggestions. */
  plan: Rec[]
  mistakes: Array<{ pattern: string; label: string; count: number }>
  toddle: { connected: boolean; error: string | null; fetchedAt: string | null }
}
