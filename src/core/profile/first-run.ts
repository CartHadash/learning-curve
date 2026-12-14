/**
 * The rules for what a first-time learner sees (first-time tour design 2026-12-05): when the tour
 * runs, and whether Deadlines and Papers are shown as extras. Plain rules, no storage.
 */
import type { ProgrammeKind, StoredProfile } from './profile'

/** Programmes that come with exams and past papers, so the exam tools start on. */
export const EXTRAS_KINDS: readonly ProgrammeKind[] = ['ib', 'a-level', 'ap']

/** Whether the exam tools start on: an existing install keeps them, and so do exam programmes. */
export function extrasDefault(stored: StoredProfile | null): boolean {
  if (!stored) return false
  if (stored.origin === 'existing') return true
  const kind = stored.profile.programmeKind
  return kind !== null && EXTRAS_KINDS.includes(kind)
}

/** His own choice (`null` = never chosen) wins over the default. */
export function showExtras(stored: StoredProfile | null, choice: boolean | null): boolean {
  return choice ?? extrasDefault(stored)
}

/** The tour runs once, for someone who has just come through setup (or skipped it). */
export function tourShouldRun(stored: StoredProfile | null, done: boolean): boolean {
  return !done && !!stored && (stored.origin === 'setup' || stored.origin === 'skipped')
}
