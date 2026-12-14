import type { Phase } from '../types'

/**
 * The lesson's phase after a (validated) tool call: probing → planning → teaching → done.
 * set_plan does not start teaching: the plan waits for his reply (see `startsTeaching`).
 */
export function nextPhase(phase: Phase, toolName: string): Phase {
  if (toolName === 'lesson_done') return 'done'
  if (phase === 'probing' && toolName === 'probe_done') return 'planning'
  return phase
}

/** True when his next reply should start teaching: the plan is drawn and waiting for him. */
export function startsTeaching(phase: Phase, hasPlan: boolean): boolean {
  return phase === 'planning' && hasPlan
}
