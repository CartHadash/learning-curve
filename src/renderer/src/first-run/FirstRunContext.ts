import { createContext } from 'react'
import type { ExtraSwitch } from '../../../shared/ipc'

/**
 * What the first-time tour design (2026-12-05) shares across the app: whether the Deadlines and
 * Papers tabs are shown (each on its own), a way to change that, and a way to start the tour
 * again. `App` provides it; screens rendered on their own (in tests) get both tabs, as before.
 */
export interface FirstRunValue {
  deadlines: boolean
  papers: boolean
  /** Grade boundaries on a subject's page: off until switched on in Settings. */
  boundaries: boolean
  /** The start screen's Continue line and week mark: on until switched off in Settings. */
  resume: boolean
  corner: boolean
  /** Study time: the sand clock, the sitting screen and the week's minutes (on until switched off). */
  time: boolean
  setTab(tab: ExtraSwitch, on: boolean): Promise<void>
  startTour(): void
}

export const FirstRunContext = createContext<FirstRunValue>({
  deadlines: true,
  papers: true,
  boundaries: false,
  resume: true,
  corner: true,
  time: true,
  setTab: async () => undefined,
  startTour: () => undefined
})
