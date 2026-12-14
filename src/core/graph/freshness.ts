/**
 * How alive the graph looks (start screen and living graph design 2026-12-04, goals 8 and 9): a
 * glow is as bright as the most recent day any of its ideas was learned or reviewed, and an idea
 * is strong, fading or neither for the sand. Since the new look (batch 6, 2026-12-11) it also
 * says which of three looks an idea's dot has.
 */
import { addDays } from '../review/schedule'

/** Full strength up to this many days since, down to FAINTEST at LONG days and beyond. */
const FRESH_DAYS = 2
const LONG_DAYS = 14
const FAINTEST = 0.4
/** An idea whose review is further off than this is strong. */
const STRONG_AFTER_DAYS = 3

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)
}

/** 1 within two days of `lastActive`, falling evenly to 0.4 at fourteen days; never active is 0.4. */
export function glowFreshness(lastActive: string | null, today: string): number {
  if (!lastActive) return FAINTEST
  const days = Math.max(0, daysBetween(lastActive, today))
  if (days <= FRESH_DAYS) return 1
  if (days >= LONG_DAYS) return FAINTEST
  return 1 - ((1 - FAINTEST) * (days - FRESH_DAYS)) / (LONG_DAYS - FRESH_DAYS)
}

export function ideaStrength(
  idea: { fading?: boolean; due?: string },
  today: string
): 'strong' | 'fading' | 'neutral' {
  if (idea.fading) return 'fading'
  if (idea.due && idea.due > addDays(today, STRONG_AFTER_DAYS)) return 'strong'
  return 'neutral'
}

/** How an idea's dot is drawn on the graph (new look design 2026-12-10, "Graph"). */
export type IdeaLook = 'known' | 'learned' | 'fading'

/**
 * Which look an idea's dot has. Known well (a glass bead): its next review is more than three
 * days off, the same line the sand draws for a strong idea. Fading (a dotted ring): clearly
 * overdue, the ideas that were drawn faint before the new look, so the graph still shows the
 * same ideas as needing him. Everything else is learned (a dot in a thin ring), which includes
 * an idea that is only just due.
 */
export function ideaLook(
  idea: { dim?: boolean; fading?: boolean; due?: string },
  today: string
): IdeaLook {
  if (idea.dim) return 'fading'
  return ideaStrength(idea, today) === 'strong' ? 'known' : 'learned'
}
