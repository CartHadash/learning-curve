export type TourScreen = 'home' | 'lesson' | 'graph'

export interface Stop {
  id: 'start' | 'lesson' | 'checks' | 'graph' | 'fading'
  screen: TourScreen
  /** The `data-tour` value of the element to spotlight. */
  target: string
  /** How far the spotlight grows beyond the target, in px. */
  pad: number
  tab: 'learn' | 'graph'
}

export const STOPS: readonly Stop[] = [
  { id: 'start', screen: 'home', target: 'composer', pad: 14, tab: 'learn' },
  { id: 'lesson', screen: 'lesson', target: 'steps', pad: 12, tab: 'learn' },
  { id: 'checks', screen: 'lesson', target: 'check', pad: 10, tab: 'learn' },
  { id: 'graph', screen: 'graph', target: 'map', pad: 0, tab: 'graph' },
  { id: 'fading', screen: 'graph', target: 'fading', pad: 26, tab: 'graph' }
]
