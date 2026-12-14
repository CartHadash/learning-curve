import type { Demo, PlanNode } from '../../../core/types'
import { tEn, type TFunction } from '../../../shared/i18n'

/** How far through its plan a lesson is, in words (up to ten; larger counts stay figures). */
const WORDS = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10'] as const
const word = (n: number, t: TFunction): string => {
  const k = WORDS[n]
  return k ? t(`lesson.plan_progress.words.${k}`) : String(n)
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** A one-line summary in the plan view, e.g. "Two steps done, three to go". */
export function progressLine(plan: PlanNode[], t: TFunction = tEn): string {
  const total = plan.length
  const done = plan.filter((p) => p.status === 'done').length
  const left = total - done
  if (done === 0) return cap(t('lesson.plan_progress.to_go', { count: total, n: word(total, t) }))
  if (left === 0)
    return total === 1
      ? t('lesson.plan_progress.one_done')
      : cap(t('lesson.plan_progress.all_done', { count: total, n: word(total, t) }))
  return cap(
    t('lesson.plan_progress.done_left', {
      count: done,
      n: word(done, t),
      left: t('lesson.plan_progress.left', { count: left, n: word(left, t) })
    })
  )
}

/** The plan steps that come with a visual, for the plan view. One that failed promises nothing. */
export const stepsWithVisual = (demos: readonly Demo[]): Set<string> =>
  new Set(
    demos.flatMap((d) =>
      d.nodeId && (d.shownSeq !== null || d.status !== 'error') ? [d.nodeId] : []
    )
  )
