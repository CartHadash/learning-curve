/** IPC channels for the start screen, appearance and the study clock. Combined into IpcContract in ../ipc.ts. */
import type { OwnNote } from '../../core/home/own-notes'
import type { WeekDay } from '../../core/home/week'
import type { SittingView } from '../../core/study/sitting'

import type { Appearance, AppearanceChange } from '../ipc'

export interface HomeChannels {
  /** The start screen's own notes and this week's days (start screen design 2026-12-04). */
  'home:notes': {
    req: void
    /** `thrown`: the questions he threw away, by `questionKey` (his own thrown notes are left out). */
    res: { own: OwnNote[]; week: WeekDay[]; studying: boolean; thrown: string[] }
  }
  /** He threw a start-screen note away, for good: `throwKey` or `questionKey`. */
  'home:throw': { req: { key: string }; res: void }
  /** The study clock (run 3): the sitting he is in, one beat of studying, another sitting time. */
  /** With a lesson's id, the answer also carries that lesson's own seconds. */
  'study:state': { req: { sessionId?: string } | void; res: SittingView }
  'study:beat': { req: { sessionId?: string } | void; res: SittingView }
  'study:set-sitting': { req: { minutes: number; usual?: boolean }; res: SittingView }
  'appearance:get': { req: void; res: Appearance }
  'appearance:set': { req: AppearanceChange; res: Appearance }
}
