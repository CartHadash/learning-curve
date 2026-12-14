/** The setup steps and features the app counts (numbers only, never what was said). */
export type SetupEventName =
  | 'welcome-shown'
  | 'sign-in-started'
  | 'signed-in'
  | 'conversation-started'
  | 'setup-done'
  | 'setup-skipped'

export type FeatureName =
  | 'lesson-started'
  | 'practice-started'
  | 'review-started'
  | 'flashcards-started'
  | 'code-check'
  | 'paper-written'
  | 'paper-marked'
  | 'file-attached'
