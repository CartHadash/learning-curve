/** Settings › Guide: its pages, and the parts How it works explains. */

/** The guide's pages, in tab order. */
export const GUIDE_PAGES = ['how', 'privacy'] as const
export type GuidePage = (typeof GUIDE_PAGES)[number]

/** The parts of the app How it works explains, in the order he meets them. */
export const HOW = [
  'lessons',
  'graph',
  'reviews',
  'cards',
  'start',
  'deadlines_papers',
  'ai',
  'keys'
] as const
export type HowPart = (typeof HOW)[number]
