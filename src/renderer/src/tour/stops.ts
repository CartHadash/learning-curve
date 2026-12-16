export type TourScreen = 'home' | 'lesson' | 'graph'

export interface Stop {
  id: 'start' | 'lesson' | 'checks' | 'graph' | 'fading'
  screen: TourScreen
  /** The `data-tour` value of the element to spotlight. */
  target: string
  /** How far the spotlight grows beyond the target, in px. */
  pad: number
  tab: 'learn' | 'graph'
  /** Whether the sidebar is held out. The lesson screen keeps it in, as the real one does: held
   *  out, it would cover the plan tree at the window's left edge that stop 2 is about. */
  sidebar: boolean
}

export const STOPS: readonly Stop[] = [
  { id: 'start', screen: 'home', target: 'composer', pad: 14, tab: 'learn', sidebar: true },
  { id: 'lesson', screen: 'lesson', target: 'steps', pad: 12, tab: 'learn', sidebar: false },
  { id: 'checks', screen: 'lesson', target: 'check', pad: 10, tab: 'learn', sidebar: false },
  { id: 'graph', screen: 'graph', target: 'map', pad: 0, tab: 'graph', sidebar: true },
  { id: 'fading', screen: 'graph', target: 'fading', pad: 26, tab: 'graph', sidebar: true }
]
