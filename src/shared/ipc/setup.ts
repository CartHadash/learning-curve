/** IPC channels for sign-in, first-run setup, the profile and tutor personas. Combined into IpcContract in ../ipc.ts. */
import type { PersonaList } from '../../core/personas/persona'
import type { VisualSkillEntry } from '../../core/engine/visual-skill'
import type { SignInState } from '../../core/setup/sign-in-plan'
import type { Session } from '../../core/types'

import type { ExtraSwitch, FirstRunState, ProfileView } from '../ipc'

export interface SetupChannels {
  /** Tutor personas (design 2026-12-03): every persona, and his default. */
  'personas:list': { req: void; res: PersonaList }
  'personas:set-default': { req: { id: string }; res: string }
  /** His learner profile as the screens read it (first-run setup design 2026-12-04). */
  'profile:get': { req: void; res: ProfileView }
  /** The first-time tour (runs once after setup) and the Deadlines and Papers tabs, each on its own. */
  'firstrun:get': { req: void; res: FirstRunState }
  'firstrun:tour-done': { req: void; res: void }
  'firstrun:set-tab': { req: { tab: ExtraSwitch; on: boolean }; res: FirstRunState }
  /** Signing in to Claude from the first page (setup design 2026-12-04 §2). */
  'setup:sign-in-check': { req: void; res: SignInState }
  'setup:sign-in-start': { req: void; res: void }
  'setup:sign-in-cancel': { req: void; res: void }
  'setup:sign-in-code': { req: { code: string }; res: void }
  /** Whether to show setup instead of the app, and the unfinished setup conversation if any. */
  'setup:status': { req: void; res: { show: boolean; sessionId: string | null } }
  /**
   * The setup conversation to show: the one named (left for the welcome page), the unfinished
   * one, or a new one (Sonnet, the app's language), started. `retry` (Continue) runs a failed or
   * never-run turn again; without it nothing is sent to Claude except a new one's first turn.
   */
  'setup:begin': { req: { sessionId?: string; retry?: boolean } | void; res: Session }
  /**
   * Run setup again: a new setup conversation (the old ones are kept) whose first turn is handed
   * his profile and asks what has changed. Its first turn is started.
   */
  'setup:rerun': { req: void; res: Session }
  /**
   * Finishes setup with whatever is known so far; it doesn't come back on its own. Skipping a
   * rerun keeps the profile he had.
   */
  'setup:skip': { req: void; res: void }
  /** A syllabus or course guide dropped into the setup conversation: into his library. */
  'setup:add-file': { req: { path: string }; res: { fileId: number; name: string } }
  /** Opens, in the browser, the running login's address or Claude's plans page (never any other). */
  'setup:open': { req: { which: 'sign-in' | 'plans' }; res: void }
  /** Opens his personas folder in Finder. */
  'personas:open-folder': { req: void; res: void }
  'visual-skills:list': { req: void; res: VisualSkillEntry[] }
  'visual-skills:open-folder': { req: void; res: void }
}
