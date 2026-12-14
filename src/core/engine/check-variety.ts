/**
 * A nudge for the teacher when his checks have become samey: too many of one kind in a row, or no
 * multiple choice at all, which is the quickest signal he can give.
 */
import type { Check } from '../types'

const NO_CHOICE =
  "Multiple choice with a confidence rating is quick for him; use it for one of the next checks, unless the next steps can't be checked that way."

/**
 * `checks` run oldest first. Only checks from teaching count: those are the ones tied to a plan
 * step (`nodeId`), while the probe's checks come before any plan and have none, so a probe full of
 * multiple choice never nudges the first teaching step away from it. Free questions are not checks
 * of his understanding, so they are ignored too.
 */
export function checkVarietyLine(checks: readonly Pick<Check, 'kind' | 'nodeId'>[]): string | null {
  const kinds = checks.filter((c) => c.nodeId && c.kind !== 'question').map((c) => c.kind)
  if (kinds.length >= 6 && !kinds.includes('choice')) return NO_CHOICE
  const last = kinds.slice(-3)
  if (last.length === 3 && last.every((k) => k === last[0]))
    return `Your last three checks were all \`${last[0]}\`. Make the next one a different kind unless this step can only be checked this way.`
  return null
}
