import type { LessonOptions } from '../../../core/lesson/lesson-options'

/**
 * What he has typed or chosen in the new-lesson box but not sent. It lives in memory, so it lasts
 * while the app is open (he goes to a lesson or the graph and comes back) and is gone after a quit.
 */
export interface NewChatDraft {
  goal: string
  files: string[]
  targets: number[]
  targetTexts: Record<number, string>
  mode: 'teach' | 'practice'
  options: LessonOptions
}

let draft: NewChatDraft | null = null

export function readDraft(): NewChatDraft | null {
  return draft
}

/** Keeps the draft, or forgets it once there is nothing left in it worth keeping. */
export function saveDraft(d: NewChatDraft): void {
  draft = d.goal.trim() || d.files.length || d.targets.length ? d : null
}

export function clearDraft(): void {
  draft = null
}
